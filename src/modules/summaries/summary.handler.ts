import { Inject, Injectable } from '@nestjs/common';
import { Tx } from '../../shared/database';
import { AI_TASK_RUNNER, AiTaskRunner } from '../ai-gateway/ai-task-runner.port';
import { LlmGateway } from '../ai-gateway/llm-gateway.port';
import { textShowsFactValue } from '../../shared/fact-text';
import { JobEvent, JobHandler, PermanentJobError } from '../jobs/job.port';
import { OPERATIONS, OperationsPort } from '../operations/operations.port';
import { SUMMARY_LLM, SummaryFact } from './summary-llm.double';

const SECTIONS = ['facts', 'parties', 'claims', 'inventory', 'timeline', 'pending'] as const;
type Section = (typeof SECTIONS)[number];
const ADD_FACTS = `select id, fact_type::text as "factType", label, value_text as "valueText", value_numeric::text as "valueNumeric", to_char(value_date, 'YYYY-MM-DD') as "valueDate"
    from app.extracted_facts where tenant_id = $1 and case_id = $2 and status in ('confirmed','corrected') order by created_at, id limit 300`;

/** dd/mm/aaaa com dia e mês ambos <= 12 e diferentes é ambíguo (dd/mm x mm/dd): marca para conferência humana, não adivinha. */
export const isAmbiguousDate = (quote: string): boolean => {
  const m = /(\d{2})\/(\d{2})\/\d{4}/.exec(quote);
  return !!m && Number(m[1]) <= 12 && Number(m[2]) <= 12 && m[1] !== m[2];
};

/**
 * Worker (ator system; RI-1/RI-2): RESUMO estruturado do caso (T3-021). Entrada = SÓ fatos conferidos por pessoa; fato proposto vira item `pending` (sem valor,
 * marcado como dependente de conferência); rejeitado não aparece. A citação do item é a do FATO (copiada pelo código); item cujo texto não reproduz o valor é
 * DESCARTADO e contado. O banco exige citação em todo item `fact` (constraint no COMMIT).
 */
@Injectable()
export class SummaryHandler {
  constructor(
    @Inject(AI_TASK_RUNNER) private readonly runner: AiTaskRunner,
    @Inject(SUMMARY_LLM) private readonly llm: LlmGateway,
    @Inject(OPERATIONS) private readonly ops: OperationsPort,
  ) {}
  readonly handle: JobHandler = (ev, tx) => this.process(ev, tx);

  async process(ev: JobEvent, tx: Tx): Promise<void> {
    const opId = String(ev.payload['operationId'] ?? '');
    try {
      const op = (await tx.query<{ status: string }>('select status from app.operations where tenant_id = $1 and id = $2', [ev.tenantId, opId])).rows[0];
      if (!op || !['queued', 'running'].includes(op.status)) return; // entrega repetida
      const r = await this.core(ev, tx);
      if (r) await this.ops.advance(tx, ev.tenantId, opId, r);
      else await this.ops.fail(tx, ev.tenantId, opId, 'needs_human_zdr_not_approved');
    } catch (e) {
      if (!(e instanceof PermanentJobError)) throw e;
      await this.ops.fail(tx, ev.tenantId, opId, e.message);
    }
  }

  private async core(ev: JobEvent, tx: Tx): Promise<Record<string, unknown> | null> {
    const caseId = String(ev.payload['caseId'] ?? '');
    const facts = (await tx.query<SummaryFact>(ADD_FACTS, [ev.tenantId, caseId])).rows;
    const pending = (
      await tx.query<{ id: string; label: string }>(
        `select id, label from app.extracted_facts where tenant_id = $1 and case_id = $2 and status = 'proposed' order by created_at, id limit 300`,
        [ev.tenantId, caseId],
      )
    ).rows;
    const run = await this.runner.run(tx, this.llm, {
      tenantId: ev.tenantId,
      caseId,
      purpose: 'summary',
      promptRef: 'resumo-processual@v0',
      input: { facts },
      manifest: { factIds: facts.map((f) => f.id) },
      requestedBy: typeof ev.payload['requestedBy'] === 'string' ? ev.payload['requestedBy'] : null,
    });
    if (!run.ok) return null;
    const byId = new Map(facts.map((f) => [f.id, f]));
    const kept: Array<{ section: Section; factId: string; text: string }> = [];
    const seen = new Set<string>();
    let dropped = 0;
    for (const raw of (Array.isArray(run.output['items']) ? run.output['items'] : []).slice(0, 600) as Array<Record<string, unknown>>) {
      const f = typeof raw['factId'] === 'string' ? byId.get(raw['factId']) : undefined;
      const text = typeof raw['text'] === 'string' ? raw['text'].trim() : '';
      const section = SECTIONS.includes(raw['section'] as Section) ? (raw['section'] as Section) : null;
      if (!f || !text || !section || section === 'pending' || !textShowsFactValue(text, f) || seen.has(`${section}:${f.id}`)) {
        dropped++;
        continue;
      }
      seen.add(`${section}:${f.id}`);
      kept.push({ section, factId: f.id, text: text.slice(0, 2000) });
    }
    const no = (
      await tx.query<{ n: number }>('select coalesce(max(version_no), 0)::int + 1 as n from app.case_summaries where tenant_id = $1 and case_id = $2', [
        ev.tenantId,
        caseId,
      ])
    ).rows[0]!.n;
    const sm = (
      await tx.query<{ id: string }>(
        'insert into app.case_summaries (tenant_id, case_id, version_no, ai_run_id, validated_facts, pending_facts, dropped_unsourced) values ($1,$2,$3,$4,$5,$6,$7) returning id',
        [ev.tenantId, caseId, no, run.runId, kept.length, pending.length, dropped],
      )
    ).rows[0]!.id;
    const pos = new Map<string, number>();
    const next = (s: string) => {
      const p = pos.get(s) ?? 0;
      pos.set(s, p + 1);
      return p;
    };
    for (const it of kept) {
      const f = byId.get(it.factId)!;
      const item = (
        await tx.query<{ id: string }>(
          `insert into app.case_summary_items (tenant_id, summary_id, case_id, section, position, kind, text, fact_id, event_date, date_ambiguous)
           values ($1,$2,$3,$4::app.summary_section,$5,'fact',$6,$7,$8,$9) returning id`,
          [ev.tenantId, sm, caseId, it.section, next(it.section), it.text, f.id, f.valueDate, await this.ambiguous(tx, ev.tenantId, f)],
        )
      ).rows[0]!.id;
      await tx.query(
        `insert into app.citations (tenant_id, case_id, summary_item_id, document_version_id, page_text_id, page_no, quote, char_start, char_end)
         select tenant_id, case_id, $3, document_version_id, page_text_id, page_no, quote, char_start, char_end from app.citations
          where tenant_id = $1 and fact_id = $2 order by page_no, char_start limit 1`,
        [ev.tenantId, f.id, item],
      );
    }
    for (const p of pending)
      await tx.query(
        `insert into app.case_summary_items (tenant_id, summary_id, case_id, section, position, kind, text) values ($1,$2,$3,'pending',$4,'pending',$5)`,
        [ev.tenantId, sm, caseId, next('pending'), `Depende de conferência humana: ${p.label}`],
      );
    return { summaryId: sm, versionNo: no, aiRunId: run.runId, validatedItems: kept.length, pendingItems: pending.length, droppedUnsourced: dropped };
  }

  private async ambiguous(tx: Tx, tenantId: string, f: SummaryFact): Promise<boolean> {
    if (f.valueDate === null) return false;
    const q = (
      await tx.query<{ quote: string }>('select quote from app.citations where tenant_id = $1 and fact_id = $2 order by page_no, char_start limit 1', [
        tenantId,
        f.id,
      ])
    ).rows[0];
    return q ? isAmbiguousDate(q.quote) : false;
  }
}
