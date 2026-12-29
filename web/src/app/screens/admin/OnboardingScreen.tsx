import { useMemo } from 'react';
import { StatusBadge } from '../../../components';
import { Link } from '../../router';
import { useApp } from '../../domain/store';
import { Card, PageHeader } from '../../../components';
import { onboardingSteps } from './logic';

export function OnboardingScreen() {
  const { state } = useApp();
  const steps = useMemo(() => onboardingSteps(state), [state]);
  const done = steps.filter((s) => s.done).length;
  const pending = steps.filter((s) => !s.done);
  const finished = steps.filter((s) => s.done);
  const next = pending[0];
  const rest = pending.slice(1);
  const num = (id: string) => steps.findIndex((s) => s.id === id) + 1;

  return (
    <>
      <PageHeader title="Onboarding guiado" subtitle="O que falta para o escritório operar." />
      <Card title={`${done} de ${steps.length} passos concluídos`}>
        <div className="app-meter" role="img" aria-label={`${done} de ${steps.length} passos concluídos`}>
          <span style={{ width: `${Math.round((done / steps.length) * 100)}%` }} />
        </div>
      </Card>

      {next ? (
        <section className="app-card adm-next" aria-label="Próximo passo">
          <span className="adm-next__eyebrow">Próximo passo</span>
          <h2 className="app-h2">
            {num(next.id)}. {next.label}
          </h2>
          <p className="app-sub adm-tight">{next.detail}</p>
          <Link to={next.to} className="adm-pill">
            Resolver
          </Link>
        </section>
      ) : (
        <Card title="Tudo pronto">
          <p className="app-sub adm-tight">Todos os passos foram concluídos. Você pode revisar qualquer um deles abaixo.</p>
        </Card>
      )}

      {rest.length > 0 && (
        <ol className="adm-list" aria-label="Passos pendentes">
          {rest.map((s) => (
            <li key={s.id} className="adm-step adm-step--todo">
              <div>
                <strong>
                  {num(s.id)}. {s.label}
                </strong>{' '}
                <StatusBadge tone="warning">Pendente</StatusBadge>
                <div className="app-sub">{s.detail}</div>
              </div>
              <Link to={s.to}>Resolver</Link>
            </li>
          ))}
        </ol>
      )}

      {finished.length > 0 && (
        <details className="adm-more">
          <summary>Passos concluídos ({finished.length})</summary>
          <ol className="adm-list">
            {finished.map((s) => (
              <li key={s.id} className="adm-step adm-step--done">
                <div>
                  <strong>
                    {num(s.id)}. {s.label}
                  </strong>{' '}
                  <StatusBadge tone="success">Concluído</StatusBadge>
                  <div className="app-sub">{s.detail}</div>
                </div>
                <Link to={s.to}>Revisar</Link>
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  );
}
