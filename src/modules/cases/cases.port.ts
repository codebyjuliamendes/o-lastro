import { Page } from '../../shared/http';
import { RequestContext } from '../../shared/request-context';
import { KeysetCursor } from '../../shared/api';

// Porta do módulo de casos usada por clients (CLI-012): lista os casos de um cliente respeitando o escopo do caso (RLS).
export interface CaseListItem {
  id: string;
  title: string;
  code: string;
  status: string;
  stage: string;
}
export interface CasesPort {
  listForClient(ctx: RequestContext, clientId: string, limit: number, after: KeysetCursor | null): Promise<Page<CaseListItem>>;
}
export const CASES_PORT = Symbol('CASES_PORT');
