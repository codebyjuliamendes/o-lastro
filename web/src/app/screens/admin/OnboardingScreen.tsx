import { useMemo } from 'react';
import { StatusBadge } from '../../../components';
import { Link } from '../../router';
import { useApp } from '../../domain/store';
import { Card, PageHeader } from '../../ui/kit';
import { onboardingSteps } from './logic';

export function OnboardingScreen() {
  const { state } = useApp();
  const steps = useMemo(() => onboardingSteps(state), [state]);
  const done = steps.filter((s) => s.done).length;

  return (
    <>
      <PageHeader title="Onboarding guiado" subtitle="O que falta para o escritório operar. O estado de cada passo vem dos dados do escritório." />
      <Card title={`${done} de ${steps.length} passos concluídos`}>
        <div className="app-meter" role="img" aria-label={`${done} de ${steps.length} passos concluídos`}>
          <span style={{ width: `${Math.round((done / steps.length) * 100)}%` }} />
        </div>
      </Card>
      <ol className="adm-list">
        {steps.map((s, i) => (
          <li key={s.id} className={`adm-step${s.done ? ' adm-step--done' : ''}`}>
            <div>
              <strong>
                {i + 1}. {s.label}
              </strong>{' '}
              <StatusBadge tone={s.done ? 'success' : 'warning'}>{s.done ? 'Concluído' : 'Pendente'}</StatusBadge>
              <div className="app-sub">{s.detail}</div>
            </div>
            <Link to={s.to}>{s.done ? 'Revisar' : 'Resolver'}</Link>
          </li>
        ))}
      </ol>
    </>
  );
}
