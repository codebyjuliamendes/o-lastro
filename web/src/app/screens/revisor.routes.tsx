import type { RouteDef } from '../router';
import { ReviewerQueue, ReviewerReport } from './revisor/screens';

/**
 * Rotas da área "revisor". Cada área é dona do próprio arquivo e da pasta screens/revisor/.
 * Para plugar no dossiê (quem dona dossie/**): `import { ReviewerPanel } from '../revisor/ReviewerPanel'` e
 * `<ReviewerPanel draftId={draft.id} />`; opcional `pendingFindings(revisorStore.getState(), draft.id)` (revisor/store)
 * para mostrar "N achados sem destino" ao lado de "Enviar para aprovação" (EST-MIN-003). O painel nunca aprova nem edita.
 */
export const routes: RouteDef[] = [
  { path: '/revisor', title: 'Revisor assistivo', roles: ['adm', 'adv', 'apo'], nav: { group: 'Trabalho', label: 'Revisor assistivo', order: 32 }, render: () => <ReviewerQueue /> },
  { path: '/revisor/:draftId', title: 'Relatório do revisor', roles: ['adm', 'adv', 'apo'], render: (p) => <ReviewerReport draftId={p.draftId ?? ''} /> },
];
