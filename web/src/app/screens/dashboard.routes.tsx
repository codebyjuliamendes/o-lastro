import type { RouteDef } from '../router';
import { DashboardScreen } from './dashboard/DashboardScreen';

/** Rotas da área "dashboard". */
export const routes: RouteDef[] = [
  { path: '/inicio', title: 'Início', roles: ['adm', 'adv', 'apo'], nav: { group: 'Trabalho', label: 'Início', order: 1 }, render: () => <DashboardScreen /> },
];
