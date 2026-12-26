import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button, ConfidenceBadge, Icon, ProvenanceBadge, SourceChip, StatusBadge } from '../../../components';
import { getCase } from '../../domain/rules';
import { useApp } from '../../domain/store';
import type { CaseDocument, Fact } from '../../domain/types';
import { Link } from '../../router';
import { Card, EmptyState, PageHeader, fmtDateTime } from '../../../components';
import { provenanceOf } from './AnaliseTab';
import { FactActions } from './FactActions';
import {
  AI_SEAL,
  FACT_STATUS_LABEL,
  SOURCE_HELP,
  VALIDATION_LABEL,
  hasVerifiedSource,
  locateCitedLine,
  parseViewerQuery,
  sourceLabel,
  viewerPath,
} from './logic';

// ---------- posição na URL (?pagina=N&linha=M): a URL é a fonte única da posição ----------

const hashSearch = (): URLSearchParams => {
  const h = typeof window === 'undefined' ? '' : window.location.hash;
  const i = h.indexOf('?');
  return new URLSearchParams(i >= 0 ? h.slice(i + 1) : '');
};
const hashKey = (): string => (typeof window === 'undefined' ? '' : window.location.hash);
const subscribeHash = (cb: () => void): (() => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};

/** Troca a posição sem empilhar histórico e sem mover foco; avisa quem escuta o hash. */
function replacePath(path: string): void {
  window.history.replaceState(null, '', `#${path}`);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

function factAt(facts: Fact[], page: number, line: number | null): Fact | undefined {
  if (line === null) return undefined;
  return facts.find((f) => f.evidence?.page === page && f.evidence.lineIndex === line);
}

/** TLA-ADV-004: visualizador com VISÃO DE FONTE (doc 09 §16). Rota /casos/:caseId/documentos/:docId. */
export function DocumentViewer({ caseId, docId }: { caseId: string; docId: string }) {
  const { state } = useApp();
  const c = getCase(state, caseId);
  const doc = state.documents.find((d) => d.id === docId && d.caseId === caseId);
  if (!c || !doc) {
    return (
      <EmptyState
        title="Documento não encontrado"
        hint="O documento não existe ou não pertence a este caso."
        action={<Link to={`/casos/${caseId}`}>Voltar ao caso</Link>}
      />
    );
  }
  return <Viewer caseCode={c.code} caseTitle={c.title} doc={doc} />;
}

function Viewer({ caseCode, caseTitle, doc }: { caseCode: string; caseTitle: string; doc: CaseDocument }) {
  const { state } = useApp();
  const facts = state.facts.filter((f) => f.documentId === doc.id);
  useSyncExternalStore(subscribeHash, hashKey, () => '');
  const pos = parseViewerQuery(hashSearch(), doc);
  const [openId, setOpenId] = useState<string | null>(() => factAt(facts, pos.page, pos.line)?.id ?? null);
  const open = facts.find((f) => f.id === openId);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const userOpened = useRef(false);

  const pageNumbers = doc.pages.map((p) => p.number);
  const idx = pageNumbers.indexOf(pos.page);
  const page = doc.pages[idx];
  const total = doc.pages.length;
  const cited = pos.line !== null ? locateCitedLine(doc, pos.page, pos.line) : undefined;
  const v = VALIDATION_LABEL[doc.validation];

  // Foco vai ao título do painel quando a PESSOA abre uma fonte (REQ-FNT-013); nada é movido em atualizações.
  useEffect(() => {
    if (openId && userOpened.current) titleRef.current?.focus();
    userOpened.current = false;
  }, [openId]);

  // Mantém a linha citada à vista sem mexer no foco.
  useEffect(() => {
    if (cited) document.getElementById(`doc-line-${cited.page.number}-${cited.lineIndex}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [cited?.page.number, cited?.lineIndex]);

  const goPage = (n: number, line?: number): void => replacePath(viewerPath(doc.caseId, doc.id, n, line));

  const openFact = (f: Fact): void => {
    userOpened.current = true;
    setOpenId(f.id);
    if (f.evidence && hasVerifiedSource(doc, f)) goPage(f.evidence.page, f.evidence.lineIndex);
    else replacePath(viewerPath(doc.caseId, doc.id, pos.page));
  };

  const closeSource = (): void => {
    const id = openId;
    setOpenId(null);
    replacePath(viewerPath(doc.caseId, doc.id, pos.page));
    if (id) window.setTimeout(() => document.querySelector<HTMLButtonElement>(`[data-fact="${id}"]`)?.focus(), 0);
  };

  const openEv = open?.evidence && hasVerifiedSource(doc, open) ? open.evidence : undefined;

  return (
    <div className="app-stack" onKeyDown={(e) => e.key === 'Escape' && open && closeSource()}>
      <PageHeader
        title={doc.name}
        subtitle={
          <>
            {caseCode} · {caseTitle} · Recebido em {fmtDateTime(doc.receivedAt)} · <StatusBadge tone={v.tone}>{v.text}</StatusBadge>
          </>
        }
        actions={<Link to={`/casos/${doc.caseId}`}>Voltar ao caso</Link>}
      />
      {doc.flaggedHiddenText && (
        <p className="doc-warn">
          <Icon name="alert" /> Texto oculto detectado: este documento não foi enviado à IA. Revise manualmente.
        </p>
      )}
      <div className="app-split">
        <section className="doc-page" aria-label={`Página ${pos.page} de ${total}`}>
          <div className="doc-pagebar">
            <Button variant="secondary" disabled={idx <= 0} onClick={() => goPage(pageNumbers[idx - 1]!)}>
              Página anterior
            </Button>
            <span role="status" className="doc-count">
              Página {pos.page} de {total}
            </span>
            <Button variant="secondary" disabled={idx < 0 || idx >= total - 1} onClick={() => goPage(pageNumbers[idx + 1]!)}>
              Próxima página
            </Button>
          </div>
          {openEv && openEv.page !== pos.page && (
            <Button variant="link" onClick={() => goPage(openEv.page, openEv.lineIndex)}>
              Ir ao trecho citado (página {openEv.page})
            </Button>
          )}
          {page && (
            <ol className="doc-lines">
              {page.lines.map((text, i) => {
                const hit = cited?.lineIndex === i;
                return (
                  <li key={i} id={`doc-line-${page.number}-${i}`} className={hit ? 'doc-line doc-line--cited' : 'doc-line'}>
                    <span className="doc-line__n" aria-hidden="true">
                      {i + 1}
                    </span>
                    <span className="doc-line__t">
                      {hit && <span className="doc-line__tag">Trecho citado</span>}
                      {text}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <aside aria-label="Campos extraídos deste documento" className="app-stack">
          <Card title="Campos extraídos deste documento" tone="ai">
            <span className="doc-seal">
              <Icon name="spark" /> {AI_SEAL}
            </span>
            {facts.length === 0 ? (
              <p className="app-sub">
                {doc.flaggedHiddenText ? 'Documento não enviado à IA: sem campos sugeridos.' : 'Nenhum campo extraído deste documento.'}
              </p>
            ) : (
              <ul className="doc-list">
                {facts.map((f) => {
                  const label = sourceLabel(doc, f);
                  const st = FACT_STATUS_LABEL[f.status];
                  return (
                    <li key={f.id} className="doc-fact">
                      <div>
                        <strong>{f.field}</strong>: {f.value || <span className="app-muted">sem valor</span>}
                      </div>
                      <div className="app-row">
                        <SourceChip
                          state={f.id === openId ? 'open' : label ? 'default' : 'no-source'}
                          label={label}
                          aria-label={label ? `Campo ${f.field}: abrir ${label}` : `Campo ${f.field}: sem fonte verificada`}
                          onClick={() => openFact(f)}
                          data-fact={f.id}
                        />
                        <StatusBadge tone={st.tone}>{st.text}</StatusBadge>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {open && (
            <section className="app-card doc-source" role="region" aria-labelledby="doc-source-title">
              <h2 id="doc-source-title" ref={titleRef} tabIndex={-1} className="app-h2">
                Fonte: {open.field}
              </h2>
              {openEv ? (
                <>
                  <p>
                    {doc.name} · Página {openEv.page} de {total}
                  </p>
                  <dl className="doc-dl">
                    <dt>Texto lido na linha {openEv.lineIndex + 1}</dt>
                    <dd className="app-mono">“{openEv.quote}”</dd>
                    <dt>Valor extraído</dt>
                    <dd>{open.value}</dd>
                  </dl>
                </>
              ) : (
                <p className="doc-warn">
                  <Icon name="alert" /> Sem página verificada: este valor é uma inferência não verificada e não pode ser conferido como fato. Corrija ou
                  rejeite.
                </p>
              )}
              <div className="app-row">
                <ProvenanceBadge value={provenanceOf(open)} />
                <ConfidenceBadge band={open.confidence} />
                <StatusBadge tone={FACT_STATUS_LABEL[open.status].tone}>{FACT_STATUS_LABEL[open.status].text}</StatusBadge>
              </div>
              {open.confidence === 'low' && <p className="app-hint">Leitura com baixa confiança. Confira o valor no documento.</p>}
              <FactActions fact={open} hasSource={hasVerifiedSource(doc, open)} />
              <details className="doc-details">
                <summary>Como funciona a fonte</summary>
                <p className="app-hint">{SOURCE_HELP}</p>
              </details>
              <Button variant="secondary" onClick={closeSource}>
                Fechar fonte
              </Button>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
