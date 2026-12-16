import { fail, getCase, getTemplate, ok, receiveDocument, runExtraction, type Outcome } from '../../domain/rules';
import type { AppState, DocPage, RequestItem } from '../../domain/types';

/** Lógica pura da demonstração do portal: simula o cliente enviando um documento (EP-POR-005/006) e a extração que segue. */

export interface PendingUpload {
  caseId: string;
  caseTitle: string;
  requestItemId: string;
  itemName: string;
  docType: string;
}

/** Primeiro item pendente, de uma solicitação já enviada ao cliente, de um caso que aguarda documentos. */
export function firstPendingUpload(state: AppState): PendingUpload | undefined {
  for (const c of state.cases) {
    if (c.stage !== 'awaiting_documents') continue;
    for (const r of state.requests) {
      if (r.caseId !== c.id || r.status === 'draft' || r.status === 'canceled') continue;
      const item: RequestItem | undefined = r.items.find((i) => i.status === 'pending');
      if (item) return { caseId: c.id, caseTitle: c.title, requestItemId: item.id, itemName: item.name, docType: item.docType };
    }
  }
  return undefined;
}

/** Texto sintético por campo esperado do modelo do caso: a extração do mock acha "Campo: valor" e cita a linha. */
export function syntheticPages(state: AppState, p: PendingUpload): DocPage[] {
  const c = getCase(state, p.caseId);
  const tpl = c ? getTemplate(state, c.templateId) : undefined;
  const fields = tpl?.checklist.find((i) => i.docType === p.docType)?.expectedFields ?? [];
  return [{ number: 1, lines: ['DOCUMENTO SINTÉTICO — NÃO É DADO REAL', `Enviado pelo cliente (simulação): ${p.itemName}`, ...fields.map((f) => `${f}: valor sintético de exemplo`)] }];
}

/**
 * Cliente "envia" o primeiro item pendente: receiveDocument + runExtraction (atores 'system' e 'ai' dentro das próprias
 * regras; a IA só propõe: nada nasce aprovado). Devolve o número de campos propostos.
 */
export function simulateClientUpload(state: AppState, at: string): Outcome<{ documentName: string; proposedFields: number }> {
  const p = firstPendingUpload(state);
  if (!p) return { state, result: fail('not_found', 'Não há item pendente em caso que aguarda documentos.') };
  const name = `${p.itemName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-enviado-pelo-cliente.pdf`;
  const rec = receiveDocument(state, { caseId: p.caseId, requestItemId: p.requestItemId, name, pages: syntheticPages(state, p), at });
  if (!rec.result.ok) return { state, result: rec.result };
  const ext = runExtraction(rec.state, { documentId: rec.result.value.id, at });
  if (!ext.result.ok) return { state, result: ext.result };
  return { state: ext.state, result: ok({ documentName: name, proposedFields: ext.result.value.length }) };
}
