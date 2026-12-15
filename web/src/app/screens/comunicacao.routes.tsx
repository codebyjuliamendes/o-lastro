import type { RouteDef } from '../router';
import { CommunicationCenter } from './comunicacao/CommunicationCenter';

/**
 * Rotas da área "comunicacao". Cada área é dona do próprio arquivo e da pasta screens/comunicacao/.
 * A aba do caso é o componente `CommunicationTab` (./comunicacao/CommunicationTab): a frente de casos plugue em /casos/:id.
 */
export const routes: RouteDef[] = [{ path: '/comunicacao', title: 'Comunicação', roles: ['adm', 'adv', 'apo'], nav: { group: 'Trabalho', label: 'Comunicação', order: 40 }, render: () => <CommunicationCenter /> }];
