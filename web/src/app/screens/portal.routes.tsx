import type { RouteDef } from '../router';
import './portal/portal.css';
import { Agenda, Candidates, Prazos } from './portal/AgendaScreens';
import { PortalDemo } from './portal/PortalDemo';

/**
 * Rotas das áreas "agenda e prazos" (equipe) e "portal" (demonstração do portal do cliente dentro do app).
 * Prazo processual só é confirmado por pessoa (RI-4): a caixa de candidatos é a única porta.
 */
export const routes: RouteDef[] = [
  { path: '/agenda', title: 'Agenda', roles: ['adv', 'apo', 'adm'], nav: { group: 'Trabalho', label: 'Agenda', order: 30 }, render: () => <Agenda /> },
  { path: '/candidatos', title: 'Caixa de candidatos a prazo', roles: ['adv', 'apo', 'adm'], nav: { group: 'Trabalho', label: 'Candidatos a prazo', order: 31 }, render: () => <Candidates /> },
  { path: '/prazos', title: 'Prazos', roles: ['adv', 'apo', 'adm'], nav: { group: 'Trabalho', label: 'Prazos', order: 32 }, render: () => <Prazos /> },
  {
    path: '/portal',
    title: 'Portal do cliente',
    roles: ['adv', 'apo', 'adm', 'ops'],
    nav: { group: 'Demonstração', label: 'Ver portal do cliente', order: 90 },
    render: () => <PortalDemo />,
  },
];
