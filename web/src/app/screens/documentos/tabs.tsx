import { EmptyState } from '../../ui/kit';

/** ABAS do workspace do caso pertencentes a "documentos". Substituir o corpo; manter assinatura (props) estável. */
export function DocumentosTab({ caseId }: { caseId: string }) {
  return <EmptyState title="Documentos" hint={`Em construção (caso ${caseId}).`} />;
}
export function AnaliseTab({ caseId }: { caseId: string }) {
  return <EmptyState title="Análise (triagem citada)" hint={`Em construção (caso ${caseId}).`} />;
}
