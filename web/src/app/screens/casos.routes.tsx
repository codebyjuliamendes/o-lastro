import type { RouteDef } from '../router';
import { Carteira } from './casos/Carteira';
import { NovoCaso } from './casos/NovoCaso';
import { Processos } from './casos/Processos';
import { Workspace } from './casos/Workspace';

/** Rotas da área "casos". '/casos/novo' vem ANTES de '/casos/:id' (primeira rota que casa vence). */
export const routes: RouteDef[] = [
  { path: '/carteira', title: 'Minha carteira', roles: ['adv', 'apo', 'adm'], nav: { group: 'Trabalho', label: 'Minha carteira', order: 2 }, render: () => <Carteira /> },
  { path: '/casos/novo', title: 'Novo caso', roles: ['adv', 'apo', 'adm'], nav: { group: 'Trabalho', label: 'Novo caso', order: 3 }, render: () => <NovoCaso /> },
  { path: '/casos/:id', title: 'Processo', roles: ['adv', 'apo', 'adm'], render: (p) => <Workspace caseId={p['id'] ?? ''} /> },
  { path: '/processos', title: 'Processos', roles: ['adm'], nav: { group: 'Gestão', label: 'Processos', order: 20 }, render: () => <Processos /> },
];
