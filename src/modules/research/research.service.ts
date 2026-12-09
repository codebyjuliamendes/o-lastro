import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Database } from '../../shared/database';
import { parseBody, requireCase } from '../../shared/api';
import { DB, RequestContext } from '../../shared/request-context';
import { CITATION_VERIFIER, CitationVerifier } from './citation-verifier.port';
import { LEGAL_RESEARCH, LegalResearchPort } from './legal-research.port';

const Body = z.object({ query: z.string().trim().min(3).max(300) });
export interface ResearchResult {
  sourceRef: string;
  kind: string;
  citation: string;
  title: string;
  excerpt: string;
  officialUrl: string;
  verification: 'verified';
}
/**
 * Pesquisa jurídica por PORTA (double sintético). Só sai resultado cuja citação o VERIFICADOR resolveu de volta na fonte (US-25-01); o que não resolve é
 * descartado e apenas contado (`discarded`): resultado sem fonte conferida não é oferecido. Sem persistência de conteúdo; rota fora do contrato (PEND-V-84).
 */
@Injectable()
export class ResearchService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(LEGAL_RESEARCH) private readonly research: LegalResearchPort,
    @Inject(CITATION_VERIFIER) private readonly verifier: CitationVerifier,
  ) {}

  async search(ctx: RequestContext, caseId: string, raw: unknown): Promise<{ data: ResearchResult[]; discarded: number }> {
    const b = parseBody(Body, raw);
    await this.db.inContext(ctx, (tx) => requireCase(tx, ctx, caseId)); // IDOR: 404 se o caso não é visível
    const found = await this.research.search(b.query);
    const data: ResearchResult[] = [];
    let discarded = 0;
    for (const r of found) {
      const v = await this.verifier.verify(r.kind, r.canonicalCitation);
      if (v.status !== 'verified' || v.sourceRef !== r.sourceRef) {
        discarded++;
        continue;
      }
      data.push({
        sourceRef: v.sourceRef,
        kind: r.kind,
        citation: v.canonicalCitation,
        title: r.title,
        excerpt: r.excerpt,
        officialUrl: v.officialUrl,
        verification: 'verified',
      });
    }
    return { data, discarded };
  }
}
