import type { RouteDef } from '../router';
import './privacidade/privacidade.css';
import { IncidentesScreen } from './privacidade/IncidentesScreen';
import { PrivacidadeScreen } from './privacidade/PrivacidadeScreen';
import { RetencaoScreen } from './privacidade/RetencaoScreen';
import { TitularesScreen } from './privacidade/TitularesScreen';

const GROUP = 'Privacidade';

/**
 * Rotas da área "privacidade" (TLA-ADM-018). Minuta sujeita a parecer jurídico (P-LGPD). A trava real é do servidor;
 * no mock, as regras em privacidade/logic.ts recusam papel indevido e qualquer ator de IA/sistema (RI-1).
 */
export const routes: RouteDef[] = [
  { path: '/privacidade/titulares', title: 'Pedidos de titulares', roles: ['adm', 'adv'], nav: { group: GROUP, label: 'Pedidos de titulares', order: 111 }, render: () => <TitularesScreen /> },
  { path: '/privacidade/retencao', title: 'Política de retenção', roles: ['adm'], nav: { group: GROUP, label: 'Retenção', order: 112 }, render: () => <RetencaoScreen /> },
  { path: '/privacidade/incidentes', title: 'Incidentes de segurança', roles: ['adm'], nav: { group: GROUP, label: 'Incidentes', order: 113 }, render: () => <IncidentesScreen /> },
  { path: '/privacidade', title: 'Privacidade e direitos do titular', roles: ['adm'], nav: { group: GROUP, label: 'Visão geral', order: 110 }, render: () => <PrivacidadeScreen /> },
];
