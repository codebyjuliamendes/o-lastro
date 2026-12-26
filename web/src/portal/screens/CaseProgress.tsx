import { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components';
import stepCurrent from '../../assets/step-current.svg';
import stepDone from '../../assets/step-done.svg';
import stepFuture from '../../assets/step-future.svg';
import type { PortalApi } from '../api/client';
import { classifyError } from '../api/errors';
import type { PortalCase } from '../api/types';
import { STAGE_ORDER, stageLabel } from '../stages';
import { STR } from '../strings';
import { ErrorPanel, PortalPage, Skeleton, type ErrorInfo, PortalHeading } from './common';

export type CaseLoad = { status: 'loading' } | { status: 'ready'; data: PortalCase } | { status: 'error'; error: ErrorInfo };

/** EP-POR-002. Estado/permissão vêm da API; aqui só classificar o erro para a UX. */
export async function loadCase(api: PortalApi, caseId: string): Promise<CaseLoad> {
  try {
    return { status: 'ready', data: await api.getCase(caseId) };
  } catch (e) {
    return { status: 'error', error: classifyError(e) };
  }
}

function Steps({ stage }: { stage: string }) {
  const cur = STAGE_ORDER.indexOf(stage as (typeof STAGE_ORDER)[number]);
  return (
    <ol className="pj-portal__steps" aria-label={STR.caseStagesLabel}>
      {STAGE_ORDER.map((s, i) => {
        const kind = cur < 0 ? 'future' : i < cur ? 'done' : i === cur ? 'current' : 'future';
        const src = kind === 'done' ? stepDone : kind === 'current' ? stepCurrent : stepFuture;
        const sr = kind === 'done' ? STR.caseStageDoneSr : kind === 'current' ? STR.caseStageCurrentSr : STR.caseStageFutureSr;
        return (
          <li key={s} className={`pj-portal__step pj-portal__step--${kind}`} {...(kind === 'current' && { 'aria-current': 'step' as const })}>
            <img src={src} alt="" width={10} height={10} />
            <span>{stageLabel(s)}</span>
            <span className="pj-sr-only">, {sr}</span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Acompanhamento do processo (Figma 31:162 Padrão, 31:212 Sem pendências, 31:258 Erro). TLA-CLI (portal), EP-POR-002.
 * Mostra só o que PortalCase expõe. Responsável/escritório NÃO existem no DTO: não são exibidos (PEND-V-100).
 * `pendingRequests` ausente (campo é proposta) != 0: nenhuma afirmação sobre pendências.
 */
export function CaseProgressView({ state, onRetry, onSendDocuments, onCopySupportCode }: { state: CaseLoad; onRetry?: () => void; onSendDocuments?: () => void; onCopySupportCode?: () => void }) {
  if (state.status === 'loading') {
    return (
      <PortalPage busy>
        <Skeleton label={STR.caseLoading} rows={4} />
      </PortalPage>
    );
  }
  if (state.status === 'error') {
    return (
      <PortalPage>
        <ErrorPanel title={STR.errOpenCaseTitle} error={state.error} {...(onRetry && { onRetry })} {...(onCopySupportCode && { onCopy: onCopySupportCode })} />
      </PortalPage>
    );
  }
  const c = state.data;
  const idx = STAGE_ORDER.indexOf(c.stage);
  const pending = c.pendingRequests;
  return (
    <PortalPage>
      <PortalHeading className="pj-portal__h2">{c.code ? `${c.title} · ${c.code}` : c.title}</PortalHeading>
      <section className="pj-portal__card pj-portal__card--info" aria-labelledby="pj-stage-h">
        <p id="pj-stage-h" className="pj-portal__label pj-portal__label--info">
          {STR.caseCurrentStage}
        </p>
        <p className="pj-portal__stage">{stageLabel(c.stage)}</p>
        {idx >= 0 && <p className="pj-portal__body">{STR.caseStepOf(idx + 1, STAGE_ORDER.length)}</p>}
        {idx >= 0 && (
          <div className="pj-portal__bar" aria-hidden="true">
            <div className="pj-portal__bar-fill" style={{ width: `${Math.round(((idx + 1) / STAGE_ORDER.length) * 100)}%` }} />
          </div>
        )}
      </section>
      {STR.caseStageHelp[c.stage] && (
        <section className="pj-portal__card" aria-labelledby="pj-now-h">
          <h3 id="pj-now-h" className="pj-portal__label">
            {STR.caseWhatNow}
          </h3>
          <p className="pj-portal__body">{STR.caseStageHelp[c.stage]}</p>
        </section>
      )}
      {pending !== undefined && pending > 0 && (
        <section className="pj-portal__card" aria-labelledby="pj-pend-h">
          <p id="pj-pend-h" className="pj-portal__label">
            {STR.casePendingTitle(pending)}
          </p>
          <p className="pj-portal__body">{STR.casePendingBody}</p>
          <Button className="pj-portal__cta" {...(onSendDocuments && { onClick: onSendDocuments })}>
            {STR.casePendingCta}
          </Button>
        </section>
      )}
      {pending === 0 && <p className="pj-portal__body">{STR.caseNoPending}</p>}
      <section aria-labelledby="pj-steps-h">
        <h3 id="pj-steps-h" className="pj-portal__label">
          {STR.caseStagesLabel}
        </h3>
        <Steps stage={c.stage} />
      </section>
    </PortalPage>
  );
}

export function CaseProgressScreen({ api, caseId, onSendDocuments }: { api: PortalApi; caseId: string; onSendDocuments: () => void }) {
  const [state, setState] = useState<CaseLoad>({ status: 'loading' });
  const load = useCallback(() => {
    setState({ status: 'loading' });
    void loadCase(api, caseId).then(setState);
  }, [api, caseId]);
  useEffect(load, [load]);
  const copy = state.status === 'error' && state.error.requestId ? () => void navigator.clipboard?.writeText(state.error.requestId!) : undefined;
  return <CaseProgressView state={state} onRetry={load} onSendDocuments={onSendDocuments} {...(copy && { onCopySupportCode: copy })} />;
}
