import type { RouteDef } from '../router';
import './financeiro/financeiro.css';
import { FaturamentoPlataformaScreen, FinanceiroCasoScreen, FinanceiroScreen } from './financeiro/screens';

/**
 * Rotas da área "financeiro". Honorários do escritório (adm, adv) e faturamento da plataforma (ops, só agregados).
 * A rota com parâmetro vem DEPOIS da exata para não ser sombreada; nenhuma entra em conflito com /plataforma/* de ops.routes.
 */
export const routes: RouteDef[] = [
  { path: '/financeiro', title: 'Financeiro', roles: ['adm', 'adv'], nav: { group: 'Gestão', label: 'Financeiro', order: 21 }, render: () => <FinanceiroScreen /> },
  { path: '/financeiro/casos/:caseId', title: 'Honorários do caso', roles: ['adm', 'adv'], render: (p) => <FinanceiroCasoScreen caseId={p.caseId ?? ''} /> },
  { path: '/plataforma/faturamento', title: 'Faturamento do escritório', roles: ['ops'], nav: { group: 'Plataforma', label: 'Faturamento', order: 6 }, render: () => <FaturamentoPlataformaScreen /> },
];
