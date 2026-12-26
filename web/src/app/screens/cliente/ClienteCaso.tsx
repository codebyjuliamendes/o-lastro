import { useApp } from '../../domain/store';
import { useSlice } from '../../domain/slice';
import { Link } from '../../router';
import { Card, EmptyState, Notice, PageHeader, fmtDateTime } from '../../../components';
import { StatusBadge } from '../../../components';
import { DEMO_LABEL, buildClientView } from './logic';
import { clienteStore } from './store';
import './cliente.css';

/** Visão do cliente por caso, para a equipe conferir ANTES de compartilhar. Frases curtas, sem termo interno. */
export function ClienteCaso({ caseId }: { caseId: string }) {
  const { state } = useApp();
  const slice = useSlice(clienteStore);
  const v = buildClientView(state, slice, caseId, new Date().toISOString());
  if (!v) return <EmptyState title="Caso não encontrado" hint="Volte para a carteira e escolha o caso de novo." action={<Link to="/carteira">Ir para Minha carteira</Link>} />;

  return (
    <>
      <PageHeader title={`O seu caso: ${v.caseTitle}`} subtitle={`${v.clientName} · CPF ${v.cpfMasked}`} actions={<Link to={`/casos/${caseId}`}>Abrir o caso (equipe)</Link>} />
      <Notice tone="info">
        <strong>Prévia para a equipe.</strong> É assim que o cliente leria esta página. Confira antes de compartilhar. Assinaturas: {DEMO_LABEL.toLowerCase()}.
      </Notice>
      <Card title="Como está">
        <p className="cl-big">{v.stageText}</p>
        <p className="app-sub">Quem cuida do seu caso: {v.responsibleName}.</p>
        {v.steps.length > 0 && (
          <ol className="cl-steps" aria-label="Etapas do seu caso">
            {v.steps.map((s, n) => (
              <li key={s.name} className={`cl-step cl-step--${s.status}`} aria-current={s.status === 'current' ? 'step' : undefined}>
                <span className="cl-step__dot" aria-hidden="true">
                  {s.status === 'done' ? '✓' : n + 1}
                </span>
                <span>
                  {s.name}
                  <span className="app-sub"> · {s.status === 'done' ? 'feito' : s.status === 'current' ? 'agora' : 'depois'}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </Card>
      <Card title="O que falta" tone={v.missing.length > 0 ? 'warning' : undefined}>
        {v.missing.length === 0 ? (
          <p className="cl-plain">Nada pendente com você. Obrigado!</p>
        ) : (
          <ul className="cl-plain">
            {v.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Documentos para assinar">
        {v.signatures.length === 0 ? (
          <p className="cl-plain">Por enquanto não há nada para assinar.</p>
        ) : (
          <ul className="cl-list">
            {v.signatures.map((s) => (
              <li key={s.title} className="cl-signer">
                <div className="cl-signer__main">
                  <strong>{s.title}</strong>
                  <span className="cl-plain">{s.text}</span>
                </div>
                <StatusBadge tone={s.tone}>{s.tone === 'success' ? 'Assinado' : s.tone === 'warning' ? 'Falta assinar' : s.tone === 'danger' ? 'Precisa de atenção' : 'Em andamento'}</StatusBadge>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Próximos passos">
        <ul className="cl-plain">
          {v.next.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </Card>
      <Card title="O que já aconteceu">
        <ol className="cl-timeline">
          {v.timeline.map((t, n) => (
            <li key={`${t.at}-${n}`}>
              <time dateTime={t.at}>{fmtDateTime(t.at)}</time>
              {t.text}
            </li>
          ))}
        </ol>
      </Card>
    </>
  );
}
