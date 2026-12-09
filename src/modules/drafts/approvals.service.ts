import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database, Tx } from '../../shared/database';
import { IdemOutcome, KeysetCursor, fieldError, isoCol, notFound, parseBody, readPage, requireCase, runIdempotent, toPage, tsKey } from '../../shared/api';
import { Page } from '../../shared/http';
import { FieldError, ProblemError } from '../../shared/problem';
import { DB, RequestContext } from '../../shared/request-context';
import { DraftContent } from './draft-content';
import { JOB_PUBLISHER, JobPublisher } from '../jobs/job.port';
import { textShowsFactValue } from '../../shared/fact-text';

export interface ApprovalDto {
  id: string;
  caseId: string;
  draftVersionId: string;
  decision: string;
  decidedBy: string;
  decidedAt: string;
  reason: string | null;
  contentHash: string | null;
  artifactHashes: Record<string, string> | null;
  acknowledgedFindings: string[];
  findingsReportHash: string | null;
}
const COLS = `a.id, a.case_id as "caseId", a.draft_version_id as "draftVersionId", a.decision::text as decision, a.decided_by as "decidedBy", ${isoCol('a.decided_at', '"decidedAt"')},
  a.reason, encode(a.content_sha256, 'hex') as "contentHash", a.artifact_hashes as "artifactHashes", a.acknowledged_findings as "acknowledgedFindings",
  encode(a.findings_report_sha256, 'hex') as "findingsReportHash"`;
const Body = z.object({
  contentHash: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  artifactHashes: z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/)).optional(),
  acknowledgedFindings: z.array(z.uuid()).max(500).optional(),
  reason: z.string().trim().max(2000).optional(),
});
type Decision = 'approved' | 'rejected' | 'changes_requested';

/**
 * RI-1/RI-3/RI-5: aprovar/rejeitar/devolver é ATO HUMANO (staff + draft.approve, carimbado pelo banco; IA/worker sem privilégio algum nesta tabela).
 * A aprovação grava o hash CONFERIDO pela pessoa e o banco o compara com o hash da versão; só a versão mais recente em revisão; edição posterior a invalida.
 */
const SQL_1 = `select ${COLS} from app.approvals a where a.tenant_id = $1 and a.id = $2`;
const SQL_2 = `select ${COLS}, ${tsKey('a.decided_at')} as sort_key from app.approvals a where a.tenant_id = $1 and a.draft_version_id = $2
            and ($3::timestamptz is null or (a.decided_at, a.id) > ($3::timestamptz, $4::uuid)) order by a.decided_at, a.id limit $5`;

@Injectable()
export class ApprovalsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(JOB_PUBLISHER) private readonly jobs: JobPublisher,
  ) {}

  private async one(tx: Tx, ctx: RequestContext, id: string): Promise<ApprovalDto> {
    return (await tx.query<ApprovalDto>(SQL_1, [ctx.tenantId, id])).rows[0] ?? notFound();
  }

  decide(ctx: RequestContext, versionId: string, decision: Decision, path: string, key: unknown, raw: unknown): Promise<IdemOutcome<ApprovalDto>> {
    const b = parseBody(Body, raw);
    if (decision === 'approved' && !b.contentHash) throw fieldError('/contentHash', 'required', 'Hash conferido da versão é obrigatório para aprovar');
    // S2: hashes de artefato (exportação) NÃO são aceitos do cliente: só serão gravados pelo servidor quando a exportação existir (T4-011, PEND-B01)
    if (b.artifactHashes !== undefined)
      throw fieldError('/artifactHashes', 'not_supported', 'artifactHashes não é aceito: vem da exportação (ainda inexistente)');
    if (decision !== 'approved' && (b.reason ?? '').length < 3) throw fieldError('/reason', 'required', 'Motivo obrigatório');
    return this.db.inContext(ctx, async (tx) => {
      const v = (
        await tx.query<{ id: string; case_id: string; draft_id: string; hash: string; state: string; latest: boolean; content: DraftContent }>(
          `select v.id, v.case_id, v.draft_id, v.content, encode(v.content_sha256, 'hex') as hash, v.review_state::text as state,
                  not exists (select 1 from app.draft_versions n where n.tenant_id = v.tenant_id and n.draft_id = v.draft_id and n.version_no > v.version_no) as latest
             from app.draft_versions v where v.tenant_id = $1 and v.id = $2`,
          [ctx.tenantId, versionId],
        )
      ).rows[0];
      if (!v) return notFound(); // IDOR: outro tenant/fora do escopo = inexistente
      return runIdempotent(
        tx,
        ctx,
        {
          key,
          required: true,
          scope: `POST /v1/draft-versions/${versionId}/${path}`,
          request: b,
          caseId: v.case_id,
          snapshot: { store: (a: ApprovalDto) => ({ id: a.id }), restore: (s: unknown) => this.one(tx, ctx, (s as { id: string }).id) },
        },
        async () => {
          await requireCase(tx, ctx, v.case_id);
          if (!v.latest) throw new ProblemError(409, 'invalid_state', 'Há versão mais recente: esta versão não pode mais ser decidida (RI-3)');
          if (v.state !== 'in_review') throw new ProblemError(409, 'invalid_state', 'Versão não está em revisão');
          if (decision === 'approved') {
            // T4-012 (US-15-05): política do tenant (EP-TEN-004: settings.approvalPolicy.fourEyes). Quatro olhos: quem editou a minuta não a aprova.
            const pol = (
              await tx.query<{ on: boolean }>(
                `select coalesce((settings #>> '{approvalPolicy,fourEyes}'), 'false') = 'true' as on from app.tenants where id = $1`,
                [ctx.tenantId],
              )
            ).rows[0];
            if (pol?.on) {
              // B3: quem criou a minuta, editou qualquer versão ou tratou achados dela não aprova (versões da IA/sistema têm created_by nulo)
              const own = await tx.query(
                `select 1 from app.drafts d where d.tenant_id = $1 and d.id = $2 and d.created_by = $3
                 union all select 1 from app.draft_versions x where x.tenant_id = $1 and x.draft_id = $2 and x.created_by = $3
                 union all select 1 from app.review_findings f join app.draft_versions x on x.tenant_id = f.tenant_id and x.id = f.draft_version_id
                            where f.tenant_id = $1 and x.draft_id = $2 and f.resolved_by = $3 limit 1`,
                [ctx.tenantId, v.draft_id, ctx.membershipId],
              );
              if (own.rowCount)
                throw new ProblemError(403, 'permission_denied', 'Quatro olhos: quem criou, editou ou tratou achados da minuta não pode aprová-la');
            }
            if (b.contentHash !== v.hash) throw new ProblemError(409, 'conflict', 'Hash conferido diverge do hash da versão (RI-3)');
            const open = (
              await tx.query<{ id: string }>(
                `select id from app.review_findings where tenant_id = $1 and draft_version_id = $2 and severity = 'critical' and status = 'open' order by id`,
                [ctx.tenantId, versionId],
              )
            ).rows;
            if (open.length)
              throw new ProblemError(
                409,
                'invalid_state',
                'Há achado(s) crítico(s) em aberto: trate-os antes de aprovar',
                open.map((f): FieldError => ({ pointer: `/findings/${f.id}`, code: 'open_critical_finding', message: 'Achado crítico em aberto' })),
              );
            // S1: reconfere AGORA (não só na criação) que cada fato citado é conferido por pessoa e que o texto da afirmação mostra o valor do fato
            const bad: FieldError[] = [];
            const ids = [...new Set(v.content.blocks.flatMap((x) => (x.type === 'assertion' ? x.factIds : [])))];
            const fx = new Map<string, { status: string; factType: string; valueText: string | null; valueNumeric: string | null; valueDate: string | null }>();
            if (ids.length) {
              const rows = (
                await tx.query<{
                  id: string;
                  status: string;
                  factType: string;
                  valueText: string | null;
                  valueNumeric: string | null;
                  valueDate: string | null;
                }>(
                  `select id, status::text as status, fact_type::text as "factType", value_text as "valueText", value_numeric::text as "valueNumeric", to_char(value_date,'YYYY-MM-DD') as "valueDate"
                   from app.extracted_facts where tenant_id = $1 and case_id = $2 and id = any($3::uuid[])`,
                  [ctx.tenantId, v.case_id, ids],
                )
              ).rows;
              for (const r of rows) fx.set(r.id, r);
            }
            v.content.blocks.forEach((blk, i) => {
              if (blk.type !== 'assertion') return;
              for (const fid of blk.factIds) {
                const f = fx.get(fid);
                if (!f || !['confirmed', 'corrected'].includes(f.status))
                  bad.push({ pointer: `/content/blocks/${i}`, code: 'fact_not_checked', message: 'Fato citado não está conferido por pessoa' });
                else if (!textShowsFactValue(blk.text, f))
                  bad.push({
                    pointer: `/content/blocks/${i}`,
                    code: 'fact_value_mismatch',
                    message: 'O texto da afirmação não reproduz o valor do fato citado',
                  });
              }
            });
            if (bad.length)
              throw new ProblemError(409, 'invalid_state', 'Há afirmação cujo fato não está conferido ou cujo texto diverge do valor do fato', bad);
            const unv = (
              await tx.query<{ n: number }>(
                `select count(*)::int as n from app.draft_version_references where tenant_id = $1 and draft_version_id = $2 and ref_kind = 'legal' and verification = 'unverified'`,
                [ctx.tenantId, versionId],
              )
            ).rows[0]!.n;
            if (unv > 0) throw new ProblemError(409, 'invalid_state', 'Há citação jurídica sem fonte verificada: substitua-a em nova versão');
          }
          const handled = (
            await tx.query<{ id: string }>(`select id from app.review_findings where tenant_id = $1 and draft_version_id = $2 and status <> 'open'`, [
              ctx.tenantId,
              versionId,
            ])
          ).rows.map((x) => x.id);
          const id = (
            await tx.query<{ id: string }>(
              `insert into app.approvals (tenant_id, case_id, draft_version_id, decision, decided_by, reason, content_sha256, artifact_hashes, acknowledged_findings, client_ip, request_id)
             values ($1,$2,$3,$4::app.approval_decision,$5,$6,$7,$8::jsonb,$9::uuid[],$10,$11) returning id`,
              [
                ctx.tenantId,
                v.case_id,
                versionId,
                decision,
                ctx.membershipId,
                b.reason ?? null,
                decision === 'approved' ? Buffer.from(b.contentHash!, 'hex') : Buffer.from(v.hash, 'hex'),
                null,
                b.acknowledgedFindings ?? handled,
                ctx.ip,
                ctx.requestId,
              ],
            )
          ).rows[0]!.id;
          await this.jobs.publish(tx, 'draft_version', versionId, `draft_version.${decision}`, { draftId: v.draft_id, caseId: v.case_id, approvalId: id });
          return { status: 201, body: await this.one(tx, ctx, id) };
        },
      );
    });
  }

  /** EP-APR-004 */
  list(ctx: RequestContext, versionId: string, q: { limit?: string; cursor?: string }): Promise<Page<ApprovalDto>> {
    const { limit, after } = readPage(q);
    return this.db.inContext(ctx, async (tx) => {
      const ok = await tx.query('select 1 from app.draft_versions where tenant_id = $1 and id = $2', [ctx.tenantId, versionId]);
      if (!ok.rowCount) notFound();
      const r = await tx.query<ApprovalDto & { sort_key: string }>(SQL_2, [ctx.tenantId, versionId, after?.k ?? null, after?.id ?? null, limit + 1]);
      const p = toPage(r.rows, limit, (x) => ({ k: x.sort_key, id: x.id }) as KeysetCursor);
      return { ...p, data: p.data.map(({ sort_key: _s, ...a }) => (void _s, a)) };
    });
  }
}
