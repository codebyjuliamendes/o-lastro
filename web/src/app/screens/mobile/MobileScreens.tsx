import { useEffect, useState } from 'react';
import { DeadlineBadge, type DeadlineKind } from '../../../components';
import { useApp } from '../../domain/store';
import { useSlice } from '../../domain/slice';
import type { AppState, Deadline } from '../../domain/types';
import { Link } from '../../router';
import { Card, EmptyState, Notice, Tabs } from '../../ui/kit';
import { badgeKind, longDate, urgencyOf } from '../portal/agenda-logic';
import {
  answerPermission, connectionLabel, isQuiet, mobileStore, notificationTexts, sendSimulated, setPref, setQuiet, todayBrief,
  type Brief, type MobileState, type PrefKey,
} from './logic';
import './mobile.css';

/** Hook de conexão (navigator.onLine + eventos). Só indica; não decide nada. */
export function useOnline(): boolean {
  const [online, setOnline] = useState<boolean>(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = (): void => setOnline(true);
    const off = (): void => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

export function ConnectionBadge({ online }: { online: boolean }) {
  return (
    <p className={`mb-conn mb-conn--${online ? 'on' : 'off'}`} role="status" aria-live="polite">
      <span className="mb-conn__dot" aria-hidden="true" />
      {connectionLabel(online)}
    </p>
  );
}

function DeadlineRow({ state, d, now }: { state: AppState; d: Deadline; now: string }) {
  const c = state.cases.find((x) => x.id === d.caseId);
  return (
    <li>
      <Link to={c ? `/casos/${c.id}` : '/agenda'} className="mb-row">
        <span className="mb-row__title">{d.title}</span>
        {c && <span className="mb-row__meta">{c.code}</span>}
        <DeadlineBadge kind={badgeKind(d) as DeadlineKind} urgency={urgencyOf(d.dueDate, now)} dateLabel={longDate(`${d.dueDate}T00:00:00.000Z`)} />
      </Link>
    </li>
  );
}

function DeadlineGroup({ state, title, items, now, empty }: { state: AppState; title: string; items: Deadline[]; now: string; empty?: string }) {
  if (!items.length && !empty) return null;
  return (
    <Card title={`${title} (${items.length})`}>
      {items.length ? (
        <ul className="mb-list">
          {items.map((d) => (
            <DeadlineRow key={d.id} state={state} d={d} now={now} />
          ))}
        </ul>
      ) : (
        <p className="app-sub">{empty}</p>
      )}
    </Card>
  );
}

/** Aba "Hoje": prazos vencidos, de hoje e dos próximos dias; documentos a conferir; candidatos a confirmar. */
export function HojeView({ state, brief, now }: { state: AppState; brief: Brief; now: string }) {
  const nothing = !brief.overdue.length && !brief.today.length && !brief.soon.length && !brief.docs.length && !brief.candidates.length;
  return (
    <div className="mb-stack">
      <DeadlineGroup state={state} title="Vencidos" items={brief.overdue} now={now} />
      <DeadlineGroup state={state} title="Vencem hoje" items={brief.today} now={now} empty="Nenhum prazo confirmado vence hoje." />
      <DeadlineGroup state={state} title="Próximos 3 dias" items={brief.soon} now={now} />
      {brief.docs.length > 0 && (
        <Card title={`Documentos a conferir (${brief.docs.length})`}>
          <ul className="mb-list">
            {brief.docs.map((d) => (
              <li key={d.id}>
                <Link to={`/casos/${d.caseId}/documentos/${d.id}`} className="mb-row">
                  <span className="mb-row__title">{d.name}</span>
                  <span className="mb-row__meta">{d.validation === 'under_review' ? 'Em conferência' : 'Aguardando conferência'}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {brief.candidates.length > 0 && (
        <Card title={`Candidatos a prazo (${brief.candidates.length})`} tone="warning">
          <p className="app-sub">Candidato não é prazo. Só uma pessoa confirma, na caixa de candidatos.</p>
          <ul className="mb-list">
            {brief.candidates.map((d) => (
              <DeadlineRow key={d.id} state={state} d={d} now={now} />
            ))}
          </ul>
          <Link to="/candidatos" className="mb-btn mb-btn--secondary">
            Abrir caixa de candidatos
          </Link>
        </Card>
      )}
      {nothing && <EmptyState title="Nada pendente para hoje" hint="Sem prazos vencidos ou próximos, documentos a conferir ou candidatos." />}
    </div>
  );
}

const PREF_LABEL: Record<PrefKey, string> = {
  overdue: 'Prazos vencidos',
  today: 'Prazos que vencem hoje',
  docs: 'Documentos a conferir',
  candidates: 'Candidatos a prazo',
};

/** Aba "Avisos": permissão (simulada) com explicação honesta, categorias, horário de silêncio e envio de teste. */
export function AvisosView({ m, brief, onChange, onTest, testMessage }: { m: MobileState; brief: Brief; onChange: (next: MobileState) => void; onTest: () => void; testMessage?: { ok: boolean; text: string } }) {
  const at = new Date().toISOString();
  return (
    <div className="mb-stack">
      <Card title="Avisos no celular">
        <Notice tone="warning">
          Simulação. Esta demonstração não tem servidor, então nenhum aviso real é enviado ao seu aparelho. O que você escolher aqui fica só neste navegador.
        </Notice>
        <p>Como seria no produto: o navegador pediria a sua autorização, e só depois chegariam avisos. Você pode recusar e continuar usando o Lastro normalmente.</p>
        <p>Os avisos trariam apenas quantidades, como "2 prazos vencem hoje", sem nome de cliente nem título de prazo, para não aparecer na tela bloqueada.</p>
        <p className="mb-status" role="status">
          {m.permission === 'not_asked' && 'Você ainda não respondeu.'}
          {m.permission === 'accepted' && 'Você aceitou os avisos (simulado).'}
          {m.permission === 'declined' && 'Você recusou os avisos (simulado). Nada será enviado.'}
        </p>
        <div className="mb-actions">
          {m.permission !== 'accepted' && (
            <button type="button" className="mb-btn" onClick={() => onChange(answerPermission(m, 'accepted', at))}>
              Aceitar avisos (simulação)
            </button>
          )}
          {m.permission === 'not_asked' && (
            <button type="button" className="mb-btn mb-btn--secondary" onClick={() => onChange(answerPermission(m, 'declined', at))}>
              Agora não
            </button>
          )}
          {m.permission === 'accepted' && (
            <button type="button" className="mb-btn mb-btn--secondary" onClick={() => onChange(answerPermission(m, 'declined', at))}>
              Desligar avisos
            </button>
          )}
        </div>
      </Card>
      <Card title="O que avisar">
        <ul className="mb-list">
          {(Object.keys(PREF_LABEL) as PrefKey[]).map((k) => (
            <li key={k}>
              <label className="mb-check">
                <input type="checkbox" checked={m.prefs[k]} onChange={(e) => onChange(setPref(m, k, e.target.checked))} />
                <span>{PREF_LABEL[k]}</span>
              </label>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Horário de silêncio">
        <label className="mb-check">
          <input type="checkbox" checked={m.prefs.quiet.enabled} onChange={(e) => onChange(setQuiet(m, { enabled: e.target.checked }))} />
          <span>Não avisar neste horário</span>
        </label>
        <div className="mb-times">
          <label className="mb-time">
            <span className="app-label">Das</span>
            <input type="time" className="mb-input" value={m.prefs.quiet.start} disabled={!m.prefs.quiet.enabled} onChange={(e) => e.target.value && onChange(setQuiet(m, { start: e.target.value }))} />
          </label>
          <label className="mb-time">
            <span className="app-label">Até</span>
            <input type="time" className="mb-input" value={m.prefs.quiet.end} disabled={!m.prefs.quiet.enabled} onChange={(e) => e.target.value && onChange(setQuiet(m, { end: e.target.value }))} />
          </label>
        </div>
      </Card>
      <Card title="Testar (simulado)">
        <p className="app-sub">Mostra aqui, na tela, o texto que seria enviado agora. Não envia nada ao aparelho.</p>
        <p className="app-sub">Prévia hoje: {notificationTexts(brief, m).join(' ') || 'nada a avisar com as categorias escolhidas.'}</p>
        <button type="button" className="mb-btn" onClick={onTest}>
          Simular um aviso agora
        </button>
        {testMessage && (
          <p className={testMessage.ok ? 'mb-ok' : 'app-error'} role="status">
            {testMessage.text}
          </p>
        )}
        {m.sent.length > 0 && (
          <ul className="mb-list" aria-label="Avisos simulados">
            {m.sent.map((n) => (
              <li key={n.id} className="mb-sim">
                <span className="mb-sim__tag">SIMULADO</span> {n.text}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

type Tab = 'hoje' | 'avisos';

function hhmmNow(): string {
  return new Date().toLocaleTimeString('en-GB', { timeZone: 'America/Fortaleza', hour: '2-digit', minute: '2-digit', hour12: false });
}

/** TLA mobile "Hoje" (360 px). Rota /mobile. */
export function MobileToday() {
  const { state, me } = useApp();
  const m = useSlice(mobileStore);
  const online = useOnline();
  const [tab, setTab] = useState<Tab>('hoje');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | undefined>();
  const now = new Date().toISOString();
  const brief = todayBrief(state, now, me.role === 'adv' ? { onlyResponsibleId: me.id } : {});
  const onTest = (): void => {
    const r = sendSimulated(m, brief, new Date().toISOString(), hhmmNow());
    if (r.ok) {
      mobileStore.set(r.state);
      setMsg({ ok: true, text: 'Aviso simulado criado abaixo.' });
    } else setMsg({ ok: false, text: r.message });
  };
  return (
    <div className="mb-page">
      <header className="mb-head">
        <h1 className="app-h1">Hoje</h1>
        <p className="app-sub">{longDate(now)}</p>
        <ConnectionBadge online={online} />
        {isQuiet(m.prefs.quiet, hhmmNow()) && <p className="app-sub">Horário de silêncio ativo.</p>}
      </header>
      <Tabs<Tab>
        label="Seções"
        value={tab}
        onChange={(t) => {
          setTab(t);
          setMsg(undefined);
        }}
        tabs={[
          { id: 'hoje', label: 'Hoje', badge: brief.overdue.length + brief.today.length },
          { id: 'avisos', label: 'Avisos' },
        ]}
      />
      {tab === 'hoje' ? <HojeView state={state} brief={brief} now={now} /> : <AvisosView m={m} brief={brief} onChange={(n) => mobileStore.set(n)} onTest={onTest} testMessage={msg} />}
    </div>
  );
}
