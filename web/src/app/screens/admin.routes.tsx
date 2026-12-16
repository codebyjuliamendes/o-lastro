import type { RouteDef } from '../router';
import './admin/admin.css';
import { AiPolicyScreen } from './admin/AiPolicyScreen';
import { AuditScreen } from './admin/AuditScreen';
import { IndicatorsScreen } from './admin/IndicatorsScreen';
import { OfficeScreen } from './admin/OfficeScreen';
import { OnboardingScreen } from './admin/OnboardingScreen';
import { TemplatesScreen } from './admin/TemplatesScreen';
import { UsersScreen } from './admin/UsersScreen';

const GROUP = 'Administração';

/** Rotas da área "admin" (PAP-ADM). A trava real é do servidor; no mock, rules.ts já recusa quem não é administrador. */
export const routes: RouteDef[] = [
  { path: '/admin/onboarding', title: 'Onboarding guiado', roles: ['adm'], nav: { group: GROUP, label: 'Onboarding guiado', order: 100 }, render: () => <OnboardingScreen /> },
  { path: '/admin/usuarios', title: 'Usuários e permissões', roles: ['adm'], nav: { group: GROUP, label: 'Usuários e permissões', order: 101 }, render: () => <UsersScreen /> },
  { path: '/admin/especialidades', title: 'Especialidades, fluxos e checklists', roles: ['adm'], nav: { group: GROUP, label: 'Fluxos e checklists', order: 102 }, render: () => <TemplatesScreen /> },
  { path: '/admin/ia', title: 'Política de IA, termos e consentimentos', roles: ['adm'], nav: { group: GROUP, label: 'Política de IA e termos', order: 103 }, render: () => <AiPolicyScreen /> },
  { path: '/admin/escritorio', title: 'Configuração do escritório', roles: ['adm'], nav: { group: GROUP, label: 'Configuração do escritório', order: 104 }, render: () => <OfficeScreen /> },
  { path: '/admin/indicadores', title: 'Indicadores e Índice de Preparação', roles: ['adm'], nav: { group: GROUP, label: 'Indicadores', order: 105 }, render: () => <IndicatorsScreen /> },
  { path: '/admin/auditoria', title: 'Auditoria', roles: ['adm'], nav: { group: GROUP, label: 'Auditoria', order: 106 }, render: () => <AuditScreen /> },
];
