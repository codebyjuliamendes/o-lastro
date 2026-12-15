import type { RouteDef } from '../router';
import { MobileToday } from './mobile/MobileScreens';

/** Rotas da área "mobile". Cada área é dona do próprio arquivo e da pasta screens/mobile/. */
export const routes: RouteDef[] = [
  { path: '/mobile', title: 'Hoje (celular)', roles: ['adm', 'adv', 'apo'], nav: { group: 'Trabalho', label: 'Hoje (celular)', order: 90 }, render: () => <MobileToday /> },
];
