import { EmptyState } from '../../ui/kit';

/** ABAS do workspace do caso pertencentes a "dossiê". Substituir o corpo; manter assinatura (props) estável. */
export function MinutasTab({ caseId }: { caseId: string }) {
  return <EmptyState title="Dossiê e minutas" hint={`Em construção (caso ${caseId}).`} />;
}
