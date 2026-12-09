import { Inject, Injectable } from '@nestjs/common';
import { Tx } from '../../shared/database';
import { AI_TASK_RUNNER, AiTaskRunner } from '../ai-gateway/ai-task-runner.port';
import { LlmGateway } from '../ai-gateway/llm-gateway.port';
import { JobEvent, JobHandler, PermanentJobError } from '../jobs/job.port';
import { OPERATIONS, OperationsPort } from '../operations/operations.port';
import { DraftBlock, textShowsFactValue } from './draft-content';
import { DRAFTING_LLM } from './drafting-llm.double';

interface Finding {
  category: 'contradiction' | 'document_divergence' | 'unfilled_variable' | 'missing_document' | 'unsourced_reference' | 'structural';
  severity: 'info' | 'warning' | 'critical';
  ruleCode: string;
  message: string;
  anchor: string | null;
  /** citações (documento+página) que sustentam o achado, quando houver (divergência cita ambos os documentos) */
  factIds?: string[];
}
const NOT_COVERED = ['mérito jurídico', 'suficiência da fundamentação', 'estratégia processual']; // REQ-IA-REV-005: declarar o que NÃO cobre
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\b(de|da|do|dos|das|e)\b/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
function lev(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length]![b.length]!;
}
/** igual | variante provável (abreviação/ruído pequeno) | divergente (REQ-IA-TRI-006): decidido por tabela de regras, nunca por LLM */
export function compareNames(a: string, b: string): 'equal' | 'variant' | 'divergent' {
  const x = norm(a),
    y = norm(b);
  if (x === y) return 'equal';
  const tx = x.split(' '),
    ty = y.split(' ');
  const abbrev =
    tx.length === ty.length && tx.every((t, i) => t === ty[i] || (t.length === 1 && ty[i]!.startsWith(t)) || (ty[i]!.length === 1 && t.startsWith(ty[i]!)));
  if (abbrev || lev(x, y) <= 2) return 'variant';
  return 'divergent';
}

/**
 * Worker (ator system; RI-1): REVISOR assistivo. Verificações DETERMINÍSTICAS (código) sempre rodam; o LLM (porta) só aponta contradições. Só PROPÕE achado `open`:
 * não edita a minuta, não aprova, não emite veredito (REQ-IA-REV-005). Declara o que não cobre. Reexecução não duplica (índice único por regra+âncora).
 * Sem versão: revisão do CASO (T3-012): divergência de parte entre documentos, com citação de AMBOS (banco exige).
 */
@Injectable()
export class ReviewHandler {
  constructor(
    @Inject(AI_TASK_RUNNER) private readonly runner: AiTaskRunner,
    @Inject(DRAFTING_LLM) private readonly llm: LlmGateway,
    @Inject(OPERATIONS) private readonly ops: OperationsPort,
  ) {}
  readonly handle: JobHandler = (ev, tx) => this.process(ev, tx);

  async process(ev: JobEvent, tx: Tx): Promise<void> {
    const opId = String(ev.payload['operationId'] ?? '');
    try {
      const op = (await tx.query<{ status: string }>('select status from app.operations where tenant_id = $1 and id = $2', [ev.tenantId, opId])).rows[0];
      if (!op || !['queued', 'running'].includes(op.status)) return;
      const result = await this.core(ev, tx);
      if (result) await this.ops.advance(tx, ev.tenantId, opId, result);
      else await this.ops.fail(tx, ev.tenantId, opId, 'needs_human_zdr_not_approved');
    } catch (e) {
      if (!(e instanceof PermanentJobError)) throw e;
      await this.ops.fail(tx, ev.tenantId, opId, e.message);
    }
  }

  private async core(ev: JobEvent, tx: Tx): Promise<Record<string, unknown> | null> {
    const caseId = String(ev.payload['caseId'] ?? '');
    const versionId = typeof ev.payload['draftVersionId'] === 'string' ? ev.payload['draftVersionId'] : null;
    const requestedBy = typeof ev.payload['requestedBy'] === 'string' ? ev.payload['requestedBy'] : null;
    const findings: Finding[] = [];
    let input: Record<string, unknown> = {};
    let checksRun = 0;
    if (versionId) {
      const v = (
        await tx.query<{ content: { blocks: DraftBlock[] } }>('select content from app.draft_versions where tenant_id = $1 and id = $2 and case_id = $3', [
          ev.tenantId,
          versionId,
          caseId,
        ])
      ).rows[0];
      if (!v) throw new PermanentJobError('version_not_found');
      const refs = (
        await tx.query<{ anchor: string; ref_kind: string; fact_id: string | null; verification: string | null }>(
          'select anchor, ref_kind, fact_id, verification from app.draft_version_references where tenant_id = $1 and draft_version_id = $2',
          [ev.tenantId, versionId],
        )
      ).rows;
      const facts = new Map(
        (
          await tx.query<{ id: string; status: string; fact_type: string; value_text: string | null; value_numeric: string | null; value_date: string | null }>(
            `select id, status::text, fact_type::text, value_text, value_numeric::text, to_char(value_date, 'YYYY-MM-DD') as value_date from app.extracted_facts
              where tenant_id = $1 and case_id = $2 and id = any($3::uuid[])`,
            [ev.tenantId, caseId, refs.map((r) => r.fact_id).filter((x): x is string => !!x)],
          )
        ).rows.map((f) => [f.id, f]),
      );
      for (const b of v.content.blocks) {
        checksRun++;
        if (b.type === 'placeholder')
          findings.push({
            category: 'unfilled_variable',
            severity: 'warning',
            ruleCode: 'placeholder_unfilled',
            message: `Lacuna não preenchida: ${b.name}`,
            anchor: b.id,
          });
        if (b.type === 'assertion')
          for (const fid of b.factIds) {
            const f = facts.get(fid);
            if (!f) continue;
            if (f.status === 'rejected')
              findings.push({
                category: 'contradiction',
                severity: 'critical',
                ruleCode: 'cited_fact_rejected',
                message: 'Afirmação fundamentada em dado que a equipe REJEITOU',
                anchor: b.id,
              });
            else if (f.status === 'proposed')
              findings.push({
                category: 'structural',
                severity: 'warning',
                ruleCode: 'fact_not_validated',
                message: 'Afirmação fundamentada em dado ainda não conferido por pessoa',
                anchor: b.id,
              });
            if (
              f.status !== 'rejected' &&
              !textShowsFactValue(b.text, { factType: f.fact_type, valueText: f.value_text, valueNumeric: f.value_numeric, valueDate: f.value_date })
            )
              findings.push({
                category: 'contradiction',
                severity: 'critical',
                ruleCode: 'reference_value_mismatch',
                message: 'O texto da afirmação não reproduz o valor do dado citado',
                anchor: b.id,
              });
          }
        if (b.type === 'legal_citation' && refs.some((r) => r.anchor === b.id && r.ref_kind === 'legal' && r.verification !== 'verified'))
          findings.push({
            category: 'unsourced_reference',
            severity: 'critical',
            ruleCode: 'legal_citation_unverified',
            message: 'Citação jurídica SEM FONTE verificada',
            anchor: b.id,
          });
      }
      input = { blocks: v.content.blocks.map((b) => ({ id: b.id, type: b.type, text: 'text' in b ? b.text : undefined })) };
    } else {
      const fs = (
        await tx.query<{ id: string; label: string; value_text: string; doc: string }>(
          `select f.id, f.label, f.value_text, (select c.document_version_id from app.citations c where c.tenant_id = f.tenant_id and c.fact_id = f.id order by c.page_no, c.char_start limit 1) as doc
             from app.extracted_facts f where f.tenant_id = $1 and f.case_id = $2 and f.status <> 'rejected' and f.fact_type = 'party_qualification' and f.value_text is not null
              order by f.created_at, f.id`,
          [ev.tenantId, caseId],
        )
      ).rows;
      const byLabel = new Map<string, typeof fs>();
      for (const f of fs) byLabel.set(f.label, [...(byLabel.get(f.label) ?? []), f]);
      for (const [label, group] of byLabel)
        for (let i = 0; i < group.length; i++)
          for (let j = i + 1; j < group.length; j++) {
            const a = group[i]!,
              b = group[j]!;
            checksRun++;
            if (a.doc === b.doc) continue; // divergência é ENTRE documentos
            const cmp = compareNames(a.value_text, b.value_text);
            if (cmp === 'equal') continue;
            const [x, y] = [a.id, b.id].sort();
            findings.push({
              category: 'document_divergence',
              severity: cmp === 'variant' ? 'info' : 'warning',
              ruleCode: cmp === 'variant' ? 'party_name_variant' : 'party_name_divergent',
              message: `Valores ${cmp === 'variant' ? 'com variação provável' : 'divergentes'} para "${label}" em dois documentos; ver as duas citações`,
              anchor: `fact:${x}|${y}`,
              factIds: [a.id, b.id],
            });
          }
      input = { divergences: findings.map((f) => ({ rule: f.ruleCode, factIds: f.factIds })) };
    }
    const run = await this.runner.run(tx, this.llm, {
      tenantId: ev.tenantId,
      caseId,
      purpose: 'review',
      promptRef: 'revisor-juridico@v0',
      input,
      manifest: { draftVersionId: versionId, checks: checksRun },
      requestedBy,
    });
    if (!run.ok) return null; // sem ZDR aprovado: PRECISA_HUMANO; nada é analisado pelo provedor
    if (versionId && Array.isArray(run.output['contradictions']))
      for (const c of (run.output['contradictions'] as Array<{ anchor?: string | null; message?: string }>).slice(0, 50))
        if (typeof c.message === 'string' && c.message.trim())
          findings.push({
            category: 'contradiction',
            severity: 'warning',
            ruleCode: 'llm_contradiction',
            message: c.message.slice(0, 2000),
            anchor: c.anchor ?? null,
          });
    let created = 0;
    for (const f of findings) {
      const ins = await tx.query<{ id: string }>(
        `insert into app.review_findings (tenant_id, case_id, draft_version_id, category, severity, rule_code, message, anchor, ai_run_id)
         values ($1,$2,$3,$4::app.finding_category,$5::app.finding_severity,$6,$7,$8,$9)
         on conflict do nothing returning id`,
        [ev.tenantId, caseId, versionId, f.category, f.severity, f.ruleCode, f.message, f.anchor, run.runId],
      );
      const fid = ins.rows[0]?.id;
      if (!fid) continue;
      created++;
      for (const factId of f.factIds ?? [])
        await tx.query(
          `insert into app.citations (tenant_id, case_id, finding_id, document_version_id, page_text_id, page_no, quote, char_start, char_end)
           select tenant_id, case_id, $3, document_version_id, page_text_id, page_no, quote, char_start, char_end from app.citations
            where tenant_id = $1 and fact_id = $2 order by page_no, char_start limit 1`,
          [ev.tenantId, factId, fid],
        );
    }
    return { aiRunId: run.runId, checksRun, findingsCreated: created, findingsTotal: findings.length, notCovered: NOT_COVERED };
  }
}
