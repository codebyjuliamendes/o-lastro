import type { RouteDef } from '../router';
import { ApprovalsQueue, ExportsLog } from './dossie/screens';

/** Rotas da área "dossie". Cada área é dona do próprio arquivo (sem colisão entre quem trabalha em paralelo). */
export const routes: RouteDef[] = [
  { path: '/aprovacoes', title: 'Aprovações', roles: ['adm', 'adv', 'apo'], nav: { group: 'Trabalho', label: 'Aprovações', order: 30 }, render: () => <ApprovalsQueue /> },
  { path: '/exportacoes', title: 'Exportações', roles: ['adm', 'adv', 'apo'], nav: { group: 'Trabalho', label: 'Exportações', order: 31 }, render: () => <ExportsLog /> },
];
