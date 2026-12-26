import { DeadlineBadge, StatusBadge } from '../../../components';
import { readiness } from '../../domain/rules';
import { useApp } from '../../domain/store';
import { Link } from '../../router';
import { Card, EmptyState } from '../../../components';
import { PrepMeter } from './CaseTable';
import { deadlineKind, longDate, urgencyOf, visibleDeadlines } from './logic';
import './casos.css';

const DRAFT_LABEL = { draft: 'Rascunho', in_review: 'Aguardando aprovação do advogado', approved: 'Aprovada', superseded: 'Substituída por versão nova' } as const;

/** Aba Visão geral: onde o caso está no fluxo, o que falta, prazos próximos e a situação do dossiê. */
export function VisaoGeralTab({ caseId }: { caseId: string }) {
  const { state } = useApp();
  const kase = state.cases.find((c) => c.id === caseId);
  if (!kase) return null;
  const tpl = state.templates.find((t) => t.id === kase.templateId);
  const rd = readiness(state, caseId);
  const now = new Date();
  const missing = state.requests
    .filter((r) => r.caseId === caseId && r.status !== 'canceled')
    .flatMap((r) => r.items)
    .filter((i) => i.isRequired && (i.status === 'pending' || i.status === 'rejected'));
  const deadlines = [...visibleDeadlines(state, caseId, 'procedural'), ...visibleDeadlines(state, caseId, 'internal')].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 4);
  const lastDraft = [...state.drafts.filter((d) => d.caseId === caseId)].sort((a, b) => b.versionNo - a.versionNo)[0];
  const docs = state.documents.filter((d) => d.caseId === caseId);
  const flagged = docs.filter((d) => d.flaggedHiddenText).length;

  const nextDeadline = deadlines[0];
  return (
    <div className="app-stack">
      <section aria-label="Resumo do caso" className="cs-kpis">
        <Card>
          <div className="cs-kpi">
            <span className="cs-kpi__n">{rd.score}%</span>
            <span className="cs-kpi__l">Índice de Preparação</span>
          </div>
        </Card>
        <Card>
          <div className="cs-kpi">
            <span className="cs-kpi__n">{missing.length}</span>
            <span className="cs-kpi__l">{missing.length === 1 ? 'Item faltante' : 'Itens faltantes'}</span>
          </div>
        </Card>
        <Card>
          <div className="cs-kpi">
            <span className="cs-kpi__n">{deadlines.length}</span>
            <span className="cs-kpi__l">{deadlines.length === 1 ? 'Prazo à vista' : 'Prazos à vista'}</span>
          </div>
        </Card>
        <Card>
          <div className="cs-kpi">
            <span className="cs-kpi__n">{lastDraft ? `v${lastDraft.versionNo}` : '-'}</span>
            <span className="cs-kpi__l">{lastDraft ? DRAFT_LABEL[lastDraft.status] : 'Sem minuta ainda'}</span>
            {lastDraft && <Link to={`/casos/${caseId}?aba=dossie`}>Abrir dossiê</Link>}
          </div>
        </Card>
      </section>
      <div className="app-grid">
        <Card title="O que falta">
          {missing.length === 0 ? (
            <p>Nenhum documento obrigatório faltante.</p>
          ) : (
            <ul className="cs-list">
              {missing.map((i) => (
                <li key={i.id}>
                  {i.name}{' '}
                  <StatusBadge tone={i.status === 'rejected' ? 'danger' : 'warning'}>{i.status === 'rejected' ? 'Reenvio solicitado' : 'Pendente'}</StatusBadge>
                </li>
              ))}
            </ul>
          )}
          {flagged > 0 && (
            <p className="app-sub">
              {flagged} {flagged === 1 ? 'documento marcado' : 'documentos marcados'} com texto oculto suspeito: {flagged === 1 ? 'não alimenta' : 'não alimentam'} a IA até uma pessoa revisar. <Link to={`/casos/${caseId}?aba=documentos`}>Ver documentos</Link>
            </p>
          )}
        </Card>
        <Card title="Próximos prazos">
          {deadlines.length === 0 ? (
            <EmptyState title="Nenhum prazo registrado" hint="Registre na aba Prazos." action={<Link to={`/casos/${caseId}?aba=prazos`}>Ir para Prazos</Link>} />
          ) : (
            <ul className="cs-list">
              {deadlines.map((d) => (
                <li key={d.id}>
                  <div>{d.title}</div>
                  <DeadlineBadge kind={deadlineKind(d)} urgency={d.status === 'candidate' ? 'normal' : urgencyOf(d.dueDate, now)} dateLabel={longDate(d.dueDate)} />
                </li>
              ))}
            </ul>
          )}
          {nextDeadline && <span className="cs-optional">Mostrando até 4; veja todos na aba Prazos.</span>}
        </Card>
      </div>
      <details className="cs-more app-card">
        <summary>Como funciona: fluxo do caso e índice</summary>
        <div className="app-stack">
          {tpl ? (
            <ol className="cs-steps">
              {tpl.steps.map((s, i) => (
                <li key={s.id} aria-current={i === kase.stepIndex ? 'step' : undefined}>
                  {s.name}
                  {s.requiresApproval ? ' (exige aprovação do advogado)' : ''}
                  {i === kase.stepIndex ? ' (etapa atual)' : i < kase.stepIndex ? ' (concluída)' : ''}
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState title="Modelo do caso indisponível" hint="O tipo de caso deste processo não está mais cadastrado." />
          )}
          <PrepMeter score={rd.score} />
          <ul className="cs-list">
            {rd.parts.map((p) => (
              <li key={p.label}>
                {p.label}: {p.done} de {p.total}
              </li>
            ))}
          </ul>
          <p className="app-sub">Conta etapas operacionais concluídas. Não mede mérito nem chance de êxito.</p>
        </div>
      </details>
    </div>
  );
}
