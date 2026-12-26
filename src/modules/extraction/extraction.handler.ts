import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { Tx } from '../../shared/database';
import { LLM_GATEWAY, LlmGateway } from '../ai-gateway/llm-gateway.port';
import { PROVIDER_POLICY, ProviderPolicy } from '../ai-gateway/provider-policy.port';
import { METERING, Metering } from '../metering/metering.port';
import { OBJECT_STORAGE, ObjectStorage } from '../documents/storage.port';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { JobEvent, JobHandler, PermanentJobError } from '../jobs/job.port';
import { OPERATIONS, OperationsPort } from '../operations/operations.port';
import { OCR_ENGINE, OcrEngine } from './ocr.port';
import { NATIVE_TEXT_READER, NativeTextReader } from './native-text.port';
import { readPagesNativeFirst } from './page-reader';
import { ProposedFact } from './fact-extraction.double';

const FACT_TYPES = new Set(['date', 'amount', 'party_qualification', 'identifier', 'address', 'event', 'clause', 'claim', 'other']);
const sha = (s: string) => createHash('sha256').update(s).digest();

/**
 * Pipeline de processamento (worker, ator system; RI-1): OCR (porta) -> páginas/texto -> LLM (porta) PROPÕE fatos -> CÓDIGO valida (trecho literal no texto
 * do OCR; offsets calculados aqui) -> grava `proposed` com citação. Nunca grava decisão: confirmar/corrigir/rejeitar é ato humano (extracted_facts_review_guard).
 * Idempotente por versão: se já há páginas, não repete (entrega repetida do evento).
 */
@Injectable()
export class ExtractionHandler {
  constructor(
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(OCR_ENGINE) private readonly ocr: OcrEngine,
    @Inject(LLM_GATEWAY) private readonly llm: LlmGateway,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
    @Inject(OPERATIONS) private readonly ops: OperationsPort,
    @Inject(PROVIDER_POLICY) private readonly policy: ProviderPolicy,
    @Inject(METERING) private readonly metering: Metering,
    // T3-008: sem leitor nativo configurado, tudo vai ao OCR (comportamento anterior).
    @Optional() @Inject(NATIVE_TEXT_READER) private readonly native: NativeTextReader | null = null,
  ) {}

  /** Registro no JobConsumer: `consumer.on('document_version.scanned', h.handle)` */
  readonly handle: JobHandler = (ev, tx) => this.process(ev, tx);

  async process(ev: JobEvent, tx: Tx): Promise<void> {
    const opId = typeof ev.payload['operationId'] === 'string' ? ev.payload['operationId'] : null;
    if (!opId) {
      await this.core(ev, tx);
      return;
    }
    // Evento de uma operação assíncrona (EP-AIX-001/DOC-011): o resultado vira progresso da operação; falha permanente fecha a operação como failed.
    try {
      const outcome = await this.core(ev, tx);
      await this.ops.advance(tx, ev.tenantId, opId, { lastOutcome: outcome });
    } catch (e) {
      if (!(e instanceof PermanentJobError)) throw e;
      await this.ops.fail(tx, ev.tenantId, opId, e.message);
    }
  }

  private async core(ev: JobEvent, tx: Tx): Promise<'processed' | 'skipped' | 'needs_human'> {
    const versionId = String(ev.payload['versionId'] ?? '');
    if (String(ev.payload['scanStatus']) !== 'clean') return 'skipped'; // só versão LIMPA é lida (antivírus antes de tudo)
    const v = (
      await tx.query<{ path: string; mime: string; case_id: string; scan: string }>(
        'select storage_path as path, mime_type as mime, case_id, scan_status::text as scan from app.document_versions where tenant_id = $1 and id = $2',
        [ev.tenantId, versionId],
      )
    ).rows[0];
    if (!v) throw new PermanentJobError('version_not_found');
    if (v.scan !== 'clean') return 'skipped';
    if ((await tx.query('select 1 from app.document_pages where tenant_id = $1 and document_version_id = $2 limit 1', [ev.tenantId, versionId])).rowCount)
      return 'skipped'; // já processada (entrega repetida ou reprocesso sem nova revisão de texto: lacuna PEND-V-77)
    // T3-001 (REQ-IA-PRV-002): sem ZDR aprovado/vigente o provedor NÃO recebe dado; fica o registro `failed` needs_human_* (custo zero) e nada é lido/gravado.
    const raw = await this.policy.check(ev.tenantId, 'extraction');
    const decision = raw.approved && !raw.evidence?.attested ? { approved: false, reason: 'zdr_evidence_missing' } : raw; // S5
    if (!decision.approved) {
      const failedId = randomUUID();
      await tx.query(
        `insert into app.ai_runs (id, tenant_id, case_id, purpose, provider, model, prompt_template, prompt_version, input_manifest, retention_policy, zdr_attested,
                                  status, error_code, tokens_in, tokens_out, finished_at)
         values ($1,$2,$3,'extraction','none','none','extract-facts','v0',$4::jsonb,'none',false,'failed',$5,0,0, now())`,
        [failedId, ev.tenantId, v.case_id, JSON.stringify({ documentVersionId: versionId }), `needs_human_${decision.reason ?? 'zdr_not_approved'}`],
      );
      await this.jobs.publish(tx, 'document_version', versionId, 'ai_run.failed', {
        runId: failedId,
        caseId: v.case_id,
        kind: 'needs_human',
        retryable: false,
      });
      return 'needs_human';
    }
    const bytes = await this.storage.read(v.path);
    if (!bytes) throw new PermanentJobError('object_missing');
    // T3-008 (ADR-013): texto nativo primeiro; OCR só nas páginas sem camada de texto. Página ilegível é gravada (aviso) mas NÃO vai ao LLM.
    const pages = await readPagesNativeFirst(this.native, this.ocr, bytes, v.mime);
    if (pages.length === 0) return 'skipped';
    const legible = pages.filter((p) => p.legible);
    const ocrCount = pages.filter((p) => p.source === 'ocr').length;
    if (legible.length === 0) {
      await this.writePages(tx, ev.tenantId, versionId, v.case_id, pages, null);
      if (ocrCount) await this.meterOcr(tx, ev.tenantId, versionId, v.case_id, ocrCount);
      return 'processed';
    }

    const runId = randomUUID();
    const t0 = Date.now();
    const out = await this.llm.complete({
      tenantId: ev.tenantId,
      purpose: 'extraction',
      promptRef: 'extract-facts@v0',
      input: { pages: legible.map((p) => ({ pageNo: p.pageNo, text: p.text })) },
      aiRunId: runId,
    });
    // Manifesto: IDs/páginas e hash da entrada, NUNCA o texto (REQ-DAT-022).
    await tx.query(
      `insert into app.ai_runs (id, tenant_id, case_id, purpose, provider, model, prompt_template, prompt_version, input_manifest, input_sha256, tokens_in, tokens_out,
                                retention_policy, zdr_attested, finished_at, latency_ms)
       values ($1,$2,$3,'extraction','llm-gateway',$4,'extract-facts','v0',$5::jsonb,$6,$7,$8,$10,true, now(), $9)`,
      [
        runId,
        ev.tenantId,
        v.case_id,
        out.model,
        JSON.stringify({ documentVersionId: versionId, pages: legible.map((p) => p.pageNo) }),
        sha(legible.map((p) => p.text).join('\f')),
        out.usage.inputTokens,
        out.usage.outputTokens,
        Date.now() - t0,
        raw.evidence!.retentionPolicy,
      ],
    );
    // T3-002: consumo medido na MESMA transação, idempotente por chave de negócio (entrega repetida não soma); excedente só alerta (nunca bloqueia).
    if (ocrCount) await this.meterOcr(tx, ev.tenantId, versionId, v.case_id, ocrCount); // só página lida por OCR consome franquia de OCR
    await this.metering.record(tx, ev.tenantId, {
      metric: 'ai_runs',
      quantity: 1,
      idempotencyKey: `ai:${runId}`,
      sourceType: 'ai_run',
      sourceId: runId,
      caseId: v.case_id,
    });
    const textIds = await this.writePages(tx, ev.tenantId, versionId, v.case_id, pages, runId);

    let count = 0;
    for (const f of ((out.output['facts'] as ProposedFact[]) ?? []).slice(0, 200)) {
      const page = textIds.get(f.pageNo);
      if (page && !legible.some((p) => p.pageNo === f.pageNo)) continue; // página ilegível não fundamenta fato
      const hasValue = f.valueText || f.valueNumeric || f.valueDate;
      if (!page || !FACT_TYPES.has(f.factType) || !f.label || !hasValue || !f.quote) continue; // proposta malformada: descartada
      const start = page.text.indexOf(f.quote); // RI-2: trecho tem que existir LITERALMENTE no texto do OCR; offsets são do código, não da IA
      if (start < 0) continue;
      const conf = Number.isFinite(f.confidence) ? Math.min(1, Math.max(0, f.confidence)) : null;
      const fid = (
        await tx.query<{ id: string }>(
          `insert into app.extracted_facts (tenant_id, case_id, fact_type, label, value_text, value_numeric, value_date, confidence, status, ai_run_id)
           values ($1,$2,$3::app.fact_type,$4,$5,$6,$7,$8,'proposed',$9) returning id`,
          [ev.tenantId, v.case_id, f.factType, f.label.slice(0, 200), f.valueText ?? null, f.valueNumeric ?? null, f.valueDate ?? null, conf, runId],
        )
      ).rows[0]!.id;
      await tx.query(
        `insert into app.citations (tenant_id, case_id, fact_id, document_version_id, page_text_id, page_no, quote, char_start, char_end)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [ev.tenantId, v.case_id, fid, versionId, page.id, f.pageNo, f.quote, start, start + f.quote.length],
      );
      // T3-024 (RI-1/RI-4): possível prazo vira SUGESTÃO (proposed) ligada ao fato citado; nunca prazo processual, nunca alerta.
      if (typeof f.deadlineHint === 'string' && f.deadlineHint.trim()) {
        await tx.query(`insert into app.procedural_deadline_suggestions (tenant_id, case_id, fact_id, hint_text, ai_run_id) values ($1,$2,$3,$4,$5)`, [
          ev.tenantId,
          v.case_id,
          fid,
          f.deadlineHint.trim().slice(0, 1000),
          runId,
        ]);
      }
      count++;
    }
    await this.jobs.publish(tx, 'ai_run', runId, 'extraction.completed', { runId, caseId: v.case_id, factCount: count });
    return 'processed';
  }

  private async meterOcr(tx: Tx, tenantId: string, versionId: string, caseId: string, quantity: number): Promise<void> {
    await this.metering.record(tx, tenantId, {
      metric: 'ocr_pages',
      quantity,
      idempotencyKey: `ocr:${versionId}`,
      sourceType: 'document_version',
      sourceId: versionId,
      caseId,
    });
  }

  /** Grava página (qualidade) + revisão 1 do texto com o MÉTODO (native_pdf|ocr) e o motor. Imutáveis (forbid_mutation). */
  private async writePages(
    tx: Tx,
    tenantId: string,
    versionId: string,
    caseId: string,
    pages: Awaited<ReturnType<typeof readPagesNativeFirst>>,
    runId: string | null,
  ): Promise<Map<number, { id: string; text: string }>> {
    const textIds = new Map<number, { id: string; text: string }>();
    for (const p of pages) {
      const pg = (
        await tx.query<{ id: string }>(
          'insert into app.document_pages (tenant_id, document_version_id, case_id, page_no, legibility_score) values ($1,$2,$3,$4,$5) returning id',
          [tenantId, versionId, caseId, p.pageNo, p.confidence],
        )
      ).rows[0]!.id;
      const pt = (
        await tx.query<{ id: string }>(
          `insert into app.document_page_texts (tenant_id, page_id, document_version_id, case_id, page_no, revision, source, engine, confidence, text, text_sha256, ai_run_id)
           values ($1,$2,$3,$4,$5,1,$6::app.text_source,$7,$8,$9,$10,$11) returning id`,
          [tenantId, pg, versionId, caseId, p.pageNo, p.source, p.engine, p.confidence, p.text, sha(p.text), runId],
        )
      ).rows[0]!.id;
      textIds.set(p.pageNo, { id: pt, text: p.text });
    }
    await tx.query('update app.document_versions set page_count = $3 where tenant_id = $1 and id = $2', [tenantId, versionId, pages.length]);
    return textIds;
  }
}
