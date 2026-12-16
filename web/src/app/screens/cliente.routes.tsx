import type { RouteDef } from '../router';
import { AssinaturaDetalhe } from './cliente/AssinaturaDetalhe';
import { Assinaturas } from './cliente/Assinaturas';
import { ClienteCaso } from './cliente/ClienteCaso';

/** Rotas da área "cliente": assinaturas simuladas e a visão do cliente por caso. */
export const routes: RouteDef[] = [
  { path: '/assinaturas', title: 'Assinaturas', roles: ['adm', 'adv', 'apo'], nav: { group: 'Trabalho', label: 'Assinaturas', order: 30 }, render: () => <Assinaturas /> },
  { path: '/assinaturas/:id', title: 'Pedido de assinatura', roles: ['adm', 'adv', 'apo'], render: (p) => <AssinaturaDetalhe packageId={p['id'] ?? ''} /> },
  { path: '/casos-cliente/:caseId', title: 'Visão do cliente', roles: ['adm', 'adv', 'apo'], render: (p) => <ClienteCaso caseId={p['caseId'] ?? ''} /> },
];
