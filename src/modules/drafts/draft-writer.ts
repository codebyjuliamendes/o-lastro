import { Database, Tx } from '../../shared/database';
import { CitationVerifier } from '../research/citation-verifier.port';
import { DraftBlock, DraftContent } from './draft-content';

/** RI-2/C1: grava o veredito do verificador pela conexão do VERIFICADOR (login próprio, ator system; `app.record_citation_verdict`), ANTES das referências `verified`. Dedupe por (tipo, referência). */
export async function recordVerdicts(
  vdb: Database | null,
  at: { tenantId: string; requestId: string; ip: string | null },
  content: DraftContent,
  legal: Map<string, Awaited<ReturnType<CitationVerifier['verify']>>>,
): Promise<void> {
  const todo = new Map<string, { b: Extract<DraftBlock, { type: 'legal_citation' }>; v: Awaited<ReturnType<CitationVerifier['verify']>> }>();
  for (const b of content.blocks as DraftBlock[]) {
    if (b.type !== 'legal_citation') continue;
    const v = legal.get(b.id);
    if (v?.status !== 'verified') continue;
    todo.set(`${b.citation.kind}|${b.citation.reference}`, { b, v });
  }
  if (todo.size === 0) return;
  if (!vdb) throw new Error('conexão do verificador de citações não configurada (veredito não pode ser gravado)');
  await vdb.inContext(
    {
      tenantId: at.tenantId,
      membershipId: null,
      role: null,
      kind: 'system',
      type: 'system',
      userId: null,
      contactId: null,
      requestId: at.requestId,
      ip: at.ip,
    },
    async (tx) => {
      for (const { b, v } of todo.values()) {
        if (v.status !== 'verified') continue;
        await tx.query(`select app.record_citation_verdict($1,$2,$3,$4,$5,$6)`, [
          b.citation.kind,
          b.citation.reference,
          v.canonicalCitation,
          v.sourceRef,
          v.sourceSha256,
          v.verifier,
        ]);
      }
    },
  );
}

/** Insere versão + referências NA MESMA transação (o banco confere a fonte no COMMIT; RI-2). */
export async function insertDraftVersion(
  tx: Tx,
  a: {
    tenantId: string;
    draftId: string;
    caseId: string;
    content: DraftContent;
    legal: Map<string, Awaited<ReturnType<CitationVerifier['verify']>>>;
    actor: 'user' | 'ai' | 'system';
    createdBy: string | null;
    aiRunId: string | null;
    state: 'sealed' | 'ai_draft';
    note: string | null;
  },
): Promise<string> {
  const id = (
    await tx.query<{ id: string }>(
      `insert into app.draft_versions (tenant_id, draft_id, case_id, version_no, content, created_by_actor, created_by, ai_run_id, review_state, change_note)
       values ($1,$2,$3,1,$4::jsonb,$5::app.actor_type,$6,$7,$8::app.draft_review_state,$9) returning id`,
      [a.tenantId, a.draftId, a.caseId, JSON.stringify(a.content), a.actor, a.createdBy, a.aiRunId, a.state, a.note],
    )
  ).rows[0]!.id;
  for (const b of a.content.blocks as DraftBlock[]) {
    if (b.type === 'assertion')
      for (const fid of b.factIds)
        await tx.query(
          `insert into app.draft_version_references (tenant_id, draft_version_id, case_id, anchor, ref_kind, fact_id) values ($1,$2,$3,$4,'fact',$5)`,
          [a.tenantId, id, a.caseId, b.id, fid],
        );
    if (b.type === 'legal_citation') {
      const v = a.legal.get(b.id)!;
      await tx.query(
        `insert into app.draft_version_references (tenant_id, draft_version_id, case_id, anchor, ref_kind, legal_kind, legal_reference, verification, source_ref, source_sha256, verified_at, verifier)
         values ($1,$2,$3,$4,'legal',$5,$6,$7,$8,$9, case when $7 = 'verified' then now() end, $10)`,
        [
          a.tenantId,
          id,
          a.caseId,
          b.id,
          b.citation.kind,
          b.citation.reference,
          v.status,
          v.status === 'verified' ? v.sourceRef : null,
          v.status === 'verified' ? v.sourceSha256 : null,
          v.verifier,
        ],
      );
    }
  }
  return id;
}
