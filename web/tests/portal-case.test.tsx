import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError, NetworkError } from '../src/portal/api/errors';
import { FIXTURE, MockPortalApi, fixtureCase } from '../src/portal/api/mock';
import { CaseProgressView, loadCase } from '../src/portal/screens/CaseProgress';
import { PROVISIONAL_SUFFIX, STR } from '../src/portal/strings';
import { STAGE_LABEL, STAGE_ORDER } from '../src/portal/stages';

const html = (n: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(n);

describe('Acompanhamento do processo (31:162 / 31:212 / 31:258)', () => {
  it('Padrão: etapa atual, pendências e CTA, 10 etapas', () => {
    const h = html(<CaseProgressView state={{ status: 'ready', data: fixtureCase('awaiting_documents', 2) }} />);
    assert.match(h, /Contrato social · 0001\/2026/);
    assert.match(h, /Etapa atual/);
    assert.match(h, /Aguardando documentos/);
    assert.match(h, /Etapa 2 de 10/);
    assert.match(h, /2 pedidos de documentos/);
    assert.match(h, /Enviar documentos/);
    assert.equal((h.match(/pj-portal__step /g) ?? []).length, 10);
    assert.equal((h.match(/aria-current="step"/g) ?? []).length, 1);
    assert.ok(h.includes(PROVISIONAL_SUFFIX.trim()));
    assert.match(h, /O que acontece agora/);
    assert.match(h, /espera documentos seus/);
  });
  it('toda etapa tem explicação simples', () => {
    for (const s of STAGE_ORDER) assert.ok(STR.caseStageHelp[s]);
  });
  it('Sem pendências (0): texto de vazio, sem CTA', () => {
    const h = html(<CaseProgressView state={{ status: 'ready', data: fixtureCase('legal_analysis', 0) }} />);
    assert.match(h, /Análise jurídica/);
    assert.match(h, /Etapa 4 de 10/);
    assert.match(h, /Você não tem pedidos pendentes/);
    assert.doesNotMatch(h, /Enviar documentos/);
  });
  it('pendingRequests ausente (campo proposto): não afirma nada sobre pendências', () => {
    const h = html(<CaseProgressView state={{ status: 'ready', data: fixtureCase('intake', 'absent') }} />);
    assert.doesNotMatch(h, /Você não tem pedidos pendentes/);
    assert.doesNotMatch(h, /Enviar documentos/);
  });
  it('Carregando: esqueleto com aria-busy', () => {
    const h = html(<CaseProgressView state={{ status: 'loading' }} />);
    assert.match(h, /aria-busy="true"/);
    assert.match(h, /role="status"/);
  });
  it('Erro (5xx): título, instrução, código de suporte e Tentar novamente', () => {
    const h = html(<CaseProgressView state={{ status: 'error', error: { kind: 'server', requestId: 'req-abc' } }} onRetry={() => undefined} />);
    assert.match(h, /Não foi possível abrir seu processo/);
    assert.match(h, /Tente novamente em instantes/);
    assert.match(h, /Código de suporte: <code>req-abc<\/code>/);
    assert.match(h, /Tentar novamente/);
  });
  it('Erro 401 (sessão): sem Tentar novamente, orienta pedir novo link', () => {
    const h = html(<CaseProgressView state={{ status: 'error', error: { kind: 'session' } }} onRetry={() => undefined} />);
    assert.match(h, /novo link/);
    assert.doesNotMatch(h, /Tentar novamente/);
  });
  it('não exibe nada interno nem promessas proibidas', () => {
    const all = [html(<CaseProgressView state={{ status: 'ready', data: { ...fixtureCase(), internalNote: 'SEGREDO-INTERNO' } as never }} />), JSON.stringify(STR), JSON.stringify(STAGE_LABEL)].join(' ');
    assert.doesNotMatch(all, /SEGREDO-INTERNO/);
    assert.doesNotMatch(all, /zero retenção|aprovado pela OAB|chancel/i);
  });
  it('etapa desconhecida não quebra a tela', () => {
    const h = html(<CaseProgressView state={{ status: 'ready', data: { ...fixtureCase(), stage: 'futura_x' as never } }} />);
    assert.match(h, /Em andamento/);
  });
  it('tabela de rótulos cobre todas as etapas do contrato', () => {
    for (const s of STAGE_ORDER) assert.ok(STAGE_LABEL[s]);
  });
});

describe('loadCase (EP-POR-002): erros 401/404/429/5xx/rede', () => {
  const cases: [Error, string][] = [
    [new ApiError(401, { requestId: 'r1' }), 'session'],
    [new ApiError(404, { code: 'not_found' }), 'not_found'],
    [new ApiError(403), 'forbidden'],
    [new ApiError(429, { retryAfterSeconds: 30 }), 'rate_limited'],
    [new ApiError(500), 'server'],
    [new ApiError(503), 'server'],
    [new NetworkError(), 'network'],
  ];
  for (const [err, kind] of cases) {
    it(`${err.message} -> ${kind}`, async () => {
      const api = new MockPortalApi();
      api.failNext('getCase', err as ApiError);
      const r = await loadCase(api, FIXTURE.caseId);
      assert.equal(r.status, 'error');
      if (r.status === 'error') assert.equal(r.error.kind, kind);
    });
  }
  it('429 com Retry-After mostra o tempo', () => {
    const h = html(<CaseProgressView state={{ status: 'error', error: { kind: 'rate_limited', retryAfterSeconds: 30 } }} onRetry={() => undefined} />);
    assert.match(h, /Aguarde 30 segundos/);
  });
  it('sucesso devolve o PortalCase', async () => {
    const r = await loadCase(new MockPortalApi(), FIXTURE.caseId);
    assert.equal(r.status, 'ready');
  });
});
