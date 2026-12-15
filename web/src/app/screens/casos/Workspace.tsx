import { StatusBadge } from '../../../components';
import { readiness } from '../../domain/rules';
import { useApp } from '../../domain/store';
import { Link, navigate } from '../../router';
import { EmptyState, Notice, Tabs } from '../../ui/kit';
import { AnaliseTab, DocumentosTab } from '../documentos/tabs';
import { MinutasTab } from '../dossie/tabs';
import { CommunicationTab } from '../comunicacao/CommunicationTab';
import { ReviewerPanel } from '../revisor/ReviewerPanel';
import { PrepMeter } from './CaseTable';
import { HistoricoTab } from './HistoricoTab';
import { PrazosTab } from './PrazosTab';
import { SolicitacoesTab } from './SolicitacoesTab';
import { VisaoGeralTab } from './VisaoGeralTab';
import { useHashQuery } from './hooks';
import { STAGE_LABEL, STAGE_TONE } from './logic';
import './casos.css';

export const TAB_IDS = ['visao', 'solicitacoes', 'documentos', 'analise', 'dossie', 'comunicacao', 'prazos', 'historico'] as const;
export type TabId = (typeof TAB_IDS)[number];
export const isTabId = (v: string | null): v is TabId => v !== null && (TAB_IDS as readonly string[]).includes(v);

/** TLA-ADV-003 Workspace do processo: cabeçalho persistente + abas. A aba ativa fica em ?aba= (link direto e botão voltar). */
export function Workspace({ caseId }: { caseId: string }) {
  const { state } = useApp();
  const query = useHashQuery();
  const kase = state.cases.find((c) => c.id === caseId);
  if (!kase) {
    return <EmptyState title="Caso não encontrado" hint="O caso não existe ou o seu perfil não o enxerga." action={<Link to="/carteira">Voltar à carteira</Link>} />;
  }
  const raw = query.get('aba');
  const tab: TabId = isTabId(raw) ? raw : 'visao';
  const client = state.clients.find((c) => c.id === kase.clientId);
  const responsible = state.members.find((m) => m.id === kase.responsibleId);
  const tpl = state.templates.find((t) => t.id === kase.templateId);
  const rd = readiness(state, caseId);
  const pendingReq = state.requests.filter((r) => r.caseId === caseId && r.status !== 'canceled').flatMap((r) => r.items).filter((i) => i.isRequired && (i.status === 'pending' || i.status === 'rejected')).length;
  const candidates = state.deadlines.filter((d) => d.caseId === caseId && d.kind === 'procedural' && d.status === 'candidate').length;

  const tabs: { id: TabId; label: string; badge?: number }[] = [
    { id: 'visao', label: 'Visão geral' },
    { id: 'solicitacoes', label: 'Solicitações', ...(pendingReq > 0 ? { badge: pendingReq } : {}) },
    { id: 'documentos', label: 'Documentos' },
    { id: 'analise', label: 'Análise' },
    { id: 'dossie', label: 'Dossiê' },
    { id: 'comunicacao', label: 'Comunicação' },
    { id: 'prazos', label: 'Prazos', ...(candidates > 0 ? { badge: candidates } : {}) },
    { id: 'historico', label: 'Histórico' },
  ];

  return (
    <>
      <header className="app-card cs-header">
        <div className="cs-header__top">
          <div>
            <p className="app-sub">
              <Link to="/carteira">Minha carteira</Link> / Caso {kase.code}
            </p>
            <h1 className="app-h1">{kase.title}</h1>
          </div>
          <StatusBadge tone={STAGE_TONE[kase.stage]}>{STAGE_LABEL[kase.stage]}</StatusBadge>
        </div>
        <div className="cs-header__top">
          <dl className="cs-facts">
            <div>
              <dt>Cliente</dt>
              <dd>
                {client?.name ?? 'Cliente removido'}
                {client && <span className="app-sub"> (CPF {client.cpfMasked})</span>}
              </dd>
            </div>
            <div>
              <dt>Código</dt>
              <dd>{kase.code}</dd>
            </div>
            <div>
              <dt>Tipo de caso</dt>
              <dd>{tpl?.name ?? 'Modelo removido'}</dd>
            </div>
            <div>
              <dt>Responsável</dt>
              <dd>{responsible?.name ?? 'Sem responsável'}</dd>
            </div>
            <div>
              <dt>Dias parado</dt>
              <dd>{kase.idleDays}</dd>
            </div>
          </dl>
          <div className="cs-prepbox">
            <span className="app-label">Índice de Preparação</span>
            <PrepMeter score={rd.score} />
            <span className="app-hint">Mede etapas operacionais concluídas, não mérito nem chance de êxito.</span>
          </div>
        </div>
      </header>
      {query.get('novo') === '1' && tab === 'solicitacoes' && <Notice tone="success">Caso criado. Revise a solicitação de documentos abaixo e envie ao cliente quando estiver pronta.</Notice>}
      <Tabs label="Abas do processo" tabs={tabs} value={tab} onChange={(id) => navigate(`/casos/${caseId}?aba=${id}`)} />
      <div role="tabpanel" aria-label={tabs.find((t) => t.id === tab)?.label}>
        {tab === 'visao' && <VisaoGeralTab caseId={caseId} />}
        {tab === 'solicitacoes' && <SolicitacoesTab caseId={caseId} />}
        {tab === 'documentos' && <DocumentosTab caseId={caseId} />}
        {tab === 'analise' && <AnaliseTab caseId={caseId} />}
        {tab === 'dossie' && (
          <>
            <MinutasTab caseId={caseId} />
            {state.drafts.filter((d) => d.caseId === caseId && (d.status === 'draft' || d.status === 'in_review')).map((d) => (
              <ReviewerPanel key={d.id} draftId={d.id} />
            ))}
          </>
        )}
        {tab === 'comunicacao' && <CommunicationTab caseId={caseId} />}
        {tab === 'prazos' && <PrazosTab caseId={caseId} />}
        {tab === 'historico' && <HistoricoTab caseId={caseId} />}
      </div>
    </>
  );
}
