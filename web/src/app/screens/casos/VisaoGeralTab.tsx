import { DeadlineBadge, StatusBadge } from '../../../components';
import { readiness } from '../../domain/rules';
import { useApp } from '../../domain/store';
import { Link } from '../../router';
import { Card, EmptyState } from '../../ui/kit';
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

  return (
    <div className="app-grid">
      <Card title="Fluxo do caso">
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
      </Card>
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
      <Card title="Índice de Preparação">
        <PrepMeter score={rd.score} />
        <ul className="cs-list">
          {rd.parts.map((p) => (
            <li key={p.label}>
              {p.label}: {p.done} de {p.total}
            </li>
          ))}
        </ul>
        <p className="app-sub">Conta etapas operacionais concluídas. Não mede mérito nem chance de êxito.</p>
      </Card>
      <Card title="Próximos prazos">
        {deadlines.length === 0 ? (
          <EmptyState title="Nenhum prazo registrado" hint="Registre prazos internos na aba Prazos." />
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
      </Card>
      <Card title="Dossiê">
        {lastDraft ? (
          <p>
            Versão {lastDraft.versionNo}: {DRAFT_LABEL[lastDraft.status]}. <Link to={`/casos/${caseId}?aba=dossie`}>Abrir dossiê</Link>
          </p>
        ) : (
          <p>Ainda não há minuta gerada para este caso.</p>
        )}
      </Card>
    </div>
  );
}
