import type { RouteDef } from '../router';
import './ops/ops.css';
import { Emergency, Queues, Rollout, Templates, TenantConsole } from './ops/screens';

/** Rotas da área "ops" (PAP-OPS, console da plataforma). O operador vê só contagens e saúde, nunca conteúdo de clientes. */
export const routes: RouteDef[] = [
  { path: '/plataforma', title: 'Console do escritório', roles: ['ops'], nav: { group: 'Plataforma', label: 'Console do escritório', order: 1 }, render: () => <TenantConsole /> },
  { path: '/plataforma/tipos', title: 'Tipos de caso do escritório', roles: ['ops'], nav: { group: 'Plataforma', label: 'Tipos de caso', order: 2 }, render: () => <Templates /> },
  { path: '/plataforma/acesso-emergencial', title: 'Acesso emergencial', roles: ['ops'], nav: { group: 'Plataforma', label: 'Acesso emergencial', order: 3 }, render: () => <Emergency /> },
  { path: '/plataforma/implantacao', title: 'Implantação e go-live', roles: ['ops'], nav: { group: 'Plataforma', label: 'Implantação e go-live', order: 4 }, render: () => <Rollout /> },
  { path: '/plataforma/filas', title: 'Monitoramento de filas', roles: ['ops'], nav: { group: 'Plataforma', label: 'Filas', order: 5 }, render: () => <Queues /> },
];
