import { Inject, Injectable, Optional } from '@nestjs/common';
import { Database, Tx } from '../../shared/database';
import { VERIFIER_DB } from '../../shared/request-context';
import { AI_TASK_RUNNER, AiTaskRunner } from '../ai-gateway/ai-task-runner.port';
import { LlmGateway } from '../ai-gateway/llm-gateway.port';
import { JOB_PUBLISHER, JobPublisher, JobEvent, JobHandler, PermanentJobError } from '../jobs/job.port';
import { OPERATIONS, OperationsPort } from '../operations/operations.port';
import { CITATION_VERIFIER, CitationVerdict, CitationVerifier } from '../research/citation-verifier.port';
import { AI_TEXT_ALLOWLIST, DirectivesSchema, DraftBlock, DraftContent, DraftContentSchema, textShowsFactValue } from './draft-content';
import { insertDraftVersion, recordVerdicts } from './draft-writer';
import { TEMPLATE_CATALOG, TemplateCatalog, ResolvedVariable, buildSkeletonBlocks } from '../templates/templates.port';
import { DRAFTING_LLM, GenFact } from './drafting-llm.double';

/**
 * Worker (ator system; RI-1): GERA uma versão `ai_draft` como PROPOSTA. Entrada = só fatos CONFERIDOS por pessoa (confirmed/corrected); a IA não escreve valor de campo.
 * O CÓDIGO barra o que a IA propõe sem fonte: afirmação sem fato citado ou cujo texto não reproduz o valor do fato vira `[PREENCHER]`; citação jurídica
 * que o verificador não resolve na fonte é DESCARTADA (REQ-IA-MIN-014). Nunca aprova, nunca exporta; a versão nasce `ai_draft` e só pessoa a leva adiante.
 */
@Injectable()
export class DraftGenerationHandler {
  constructor(
    @Inject(AI_TASK_RUNNER) private readonly runner: AiTaskRunner,
    @Inject(DRAFTING_LLM) private readonly llm: LlmGateway,
    @Inject(CITATION_VERIFIER) private readonly verifier: CitationVerifier,
    @Inject(OPERATIONS) private readonly ops: OperationsPort,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    @Optional() @Inject(TEMPLATE_CATALOG) private readonly templates?: TemplateCatalog,
    @Optional() @Inject(VERIFIER_DB) private readonly verifierDb: Database | null = null,
  ) {}
  readonly handle: JobHandler = (ev, tx) => this.process(ev, tx);

  async process(ev: JobEvent, tx: Tx): Promise<void> {
    const opId = String(ev.payload['operationId'] ?? '');
    try {
      const outcome = await this.core(ev, tx, opId);
      if (outcome.kind === 'skipped') return;
      await this.ops.advance(tx, ev.tenantId, opId, outcome.result);
    } catch (e) {
      if (!(e instanceof PermanentJobError)) throw e;
      await this.ops.fail(tx, ev.tenantId, opId, e.message);
    }
  }

  private async core(ev: JobEvent, tx: Tx, opId: string): Promise<{ kind: 'skipped' } | { kind: 'done'; result: Record<string, unknown> }> {
    const draftId = String(ev.payload['draftId'] ?? '');
    const op = (await tx.query<{ status: string }>('select status from app.operations where tenant_id = $1 and id = $2', [ev.tenantId, opId])).rows[0];
    if (!op || !['queued', 'running'].includes(op.status)) return { kind: 'skipped' }; // entrega repetida: não gera duas versões
    const d = (await tx.query<{ case_id: string }>('select case_id from app.drafts where tenant_id = $1 and id = $2', [ev.tenantId, draftId])).rows[0];
    if (!d) throw new PermanentJobError('draft_not_found');
    const facts = (
      await tx.query<{ id: string; factType: string; label: string; valueText: string | null; valueNumeric: string | null; valueDate: string | null }>(
        `select id, fact_type::text as "factType", label, value_text as "valueText", value_numeric::text as "valueNumeric", to_char(value_date, 'YYYY-MM-DD') as "valueDate"
           from app.extracted_facts where tenant_id = $1 and case_id = $2 and status in ('confirmed','corrected') order by created_at, id limit 200`,
        [ev.tenantId, d.case_id],
      )
    ).rows as GenFact[];
    // minuta de MODELO homologado: preenchimento DETERMINÍSTICO por código (sem LLM): valor de fato conferido vira afirmação com fact_id (RI-2); o resto fica lacuna
    const sk = await this.templates?.skeletonOfDraft(tx, ev.tenantId, draftId);
    if (sk) return this.fromTemplate(ev, tx, draftId, d.case_id, sk, facts);
    const requestedBy = typeof ev.payload['requestedBy'] === 'string' ? ev.payload['requestedBy'] : null;
    const run = await this.runner.run(tx, this.llm, {
      tenantId: ev.tenantId,
      caseId: d.case_id,
      purpose: 'draft_generation',
      promptRef: 'draft-minuta@v0',
      input: { facts, directives: DirectivesSchema.safeParse(ev.payload['directives'] ?? {}).data ?? {} }, // S4: só o schema fechado chega ao prompt
      manifest: { draftId, factIds: facts.map((f) => f.id) },
      requestedBy,
    });
    if (!run.ok) {
      await this.ops.fail(tx, ev.tenantId, opId, `needs_human_${run.reason}`);
      return { kind: 'skipped' };
    }
    const byId = new Map(facts.map((f) => [f.id, f]));
    const blocks: DraftBlock[] = [];
    const legalAt = new Map<number, CitationVerdict>();
    let dropped = 0;
    const raw = Array.isArray(run.output['blocks']) ? (run.output['blocks'] as unknown[]) : [];
    for (const [i, rb] of raw.slice(0, 500).entries()) {
      const p = DraftContentSchema.safeParse({ blocks: [rb] });
      const id = typeof (rb as { id?: unknown })?.id === 'string' ? String((rb as { id: string }).id) : `x-${i}`;
      const placeholder = (name: string): DraftBlock => ({ type: 'placeholder', id: `p-${i}`, name, hint: 'proposta da IA descartada: sem fonte verificável' });
      if (!p.success) {
        dropped++;
        blocks.push(placeholder('bloco inválido'));
        continue;
      }
      let b: DraftBlock = p.data.blocks[0]!;
      // B1/RI-2: texto livre da IA só entra se estiver na lista fechada; o resto é descartado (placeholder)
      if (b.type === 'text' && !AI_TEXT_ALLOWLIST.includes(b.text)) {
        dropped++;
        blocks.push(placeholder('texto livre da IA descartado'));
        continue;
      }
      if (b.type === 'assertion') {
        const text = b.text;
        const ok = b.factIds.every((f) => byId.has(f) && textShowsFactValue(text, byId.get(f)!));
        if (!ok) {
          dropped++;
          blocks.push(placeholder('afirmação sem fonte'));
          continue;
        }
      }
      if (b.type === 'legal_citation') {
        const v = await this.verifier.verify(b.citation.kind, b.citation.reference);
        if (v.status !== 'verified') {
          dropped++;
          blocks.push(placeholder('fundamentação jurídica a verificar'));
          continue;
        }
        b = { ...b, text: v.canonicalCitation }; // B1: o texto é RENDERIZADO da citação canônica da fonte, nunca o texto proposto pela IA
        legalAt.set(blocks.length, v);
      }
      blocks.push({ ...b, id } as DraftBlock);
    }
    if (blocks.length === 0) blocks.push({ type: 'placeholder', id: 'p-0', name: 'conteúdo da minuta' });
    // ids únicos (um id proposto pela IA pode colidir com placeholder gerado): renomeia a ocorrência repetida
    const seen = new Set<string>();
    const legal = new Map<string, CitationVerdict>();
    blocks.forEach((b, i) => {
      let id = b.id;
      for (let n = 1; seen.has(id); n++) id = `${b.id}-d${n}`;
      seen.add(id);
      blocks[i] = { ...b, id } as DraftBlock;
      const v = legalAt.get(i);
      if (v) legal.set(id, v);
    });
    // conteúdo INTEIRO revalidado pelo mesmo schema da edição humana
    const checked = DraftContentSchema.safeParse({ blocks });
    if (!checked.success) throw new PermanentJobError('draft_content_invalid');
    const content: DraftContent = checked.data;
    await recordVerdicts(this.verifierDb, { tenantId: ev.tenantId, requestId: ev.eventId, ip: null }, content, legal); // C1: conexão do verificador, commit antes das referências `verified`
    const versionId = await insertDraftVersion(tx, {
      tenantId: ev.tenantId,
      draftId,
      caseId: d.case_id,
      content,
      legal,
      actor: 'ai',
      createdBy: null,
      aiRunId: run.runId,
      state: 'ai_draft',
      note: null,
    });
    await this.jobs.publish(tx, 'draft_version', versionId, 'draft_version.created', { draftId, caseId: d.case_id, actor: 'ai' });
    return { kind: 'done', result: { versionId, aiRunId: run.runId, discardedProposals: dropped, factsUsed: facts.length } };
  }

  private async fromTemplate(
    ev: JobEvent,
    tx: Tx,
    draftId: string,
    caseId: string,
    sk: NonNullable<Awaited<ReturnType<TemplateCatalog['skeletonOfDraft']>>>,
    facts: GenFact[],
  ): Promise<{ kind: 'done'; result: Record<string, unknown> }> {
    const resolved = new Map<string, ResolvedVariable>();
    for (const v of sk.variables) {
      if (v.type === 'ai_block' || !v.sourceFactType) continue; // trecho redigido: pessoa preenche (a IA não escreve valor de campo)
      const f = facts.find((x) => x.factType === v.sourceFactType);
      if (!f) continue;
      const text =
        f.valueNumeric !== null
          ? Number(f.valueNumeric).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          : f.valueDate !== null
            ? f.valueDate.split('-').reverse().join('/')
            : f.valueText;
      if (text && textShowsFactValue(text, f)) resolved.set(v.key, { text, factIds: [f.id] });
    }
    const checked = DraftContentSchema.safeParse({ blocks: buildSkeletonBlocks(sk, resolved) });
    if (!checked.success) throw new PermanentJobError('draft_content_invalid');
    const versionId = await insertDraftVersion(tx, {
      tenantId: ev.tenantId,
      draftId,
      caseId,
      content: checked.data,
      legal: new Map(),
      actor: 'system',
      createdBy: null,
      aiRunId: null,
      state: 'ai_draft',
      note: 'preenchimento determinístico do modelo',
    });
    await this.jobs.publish(tx, 'draft_version', versionId, 'draft_version.created', { draftId, caseId, actor: 'system' });
    return { kind: 'done', result: { versionId, filled: resolved.size, templateVersionId: sk.versionId } };
  }
}
