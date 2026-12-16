import type { RouteDef } from '../router';
import { Comparador } from './modelos/Comparador';
import { ModeloEditor } from './modelos/ModeloEditor';
import { ModelosList } from './modelos/ModelosList';

/** Rotas da área "modelos". Cada área é dona do próprio arquivo e da pasta screens/modelos/. */
export const routes: RouteDef[] = [
  { path: '/modelos', title: 'Modelos de peça', roles: ['adm', 'adv', 'apo'], nav: { group: 'Trabalho', label: 'Modelos', order: 40 }, render: () => <ModelosList /> },
  { path: '/modelos/:id', title: 'Editor de modelo', roles: ['adm', 'adv', 'apo'], render: (p) => <ModeloEditor id={p.id ?? ''} /> },
  { path: '/comparador', title: 'Comparador de versões', roles: ['adm', 'adv', 'apo'], nav: { group: 'Trabalho', label: 'Comparador', order: 41 }, render: () => <Comparador /> },
];
