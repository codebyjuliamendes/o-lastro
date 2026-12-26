import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError, NetworkError } from '../src/portal/api/errors';
import { FIXTURE, MockPortalApi, MockSignedUploader } from '../src/portal/api/mock';
import { UploadView, loadUpload, statusSummary, type UploadLoad } from '../src/portal/screens/Upload';
import { UploadController, sha256HexOfBlob, type UploadState } from '../src/portal/upload/controller';
import { MAX_FILE_BYTES, checkFile } from '../src/portal/upload/validation';

const html = (n: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(n);
const pdf = (name = 'Contrato.pdf', size = 10) => ({ name, size, type: 'application/pdf', blob: new Blob([new Uint8Array(size)]) });

function setup() {
  const api = new MockPortalApi();
  const uploader = new MockSignedUploader();
  let n = 0;
  const ctl = new UploadController({ api, uploader, newId: () => `key-${String(++n).padStart(8, '0')}`, sha256Hex: sha256HexOfBlob }, FIXTURE.requestId);
  ctl.setItem(FIXTURE.itemIds[0]!);
  return { api, uploader, ctl };
}
const ready = async (): Promise<UploadLoad> => loadUpload(new MockPortalApi(), undefined);
const base: UploadState = { files: [], busy: false };

describe('Upload (25:58 / 25:66 / 25:74): views', () => {
  it('Padrão', async () => {
    const h = html(<UploadView load={await ready()} upload={{ ...base, itemId: FIXTURE.itemIds[0] }} />);
    assert.match(h, /Envie seus documentos/);
    assert.match(h, /Toque para escolher arquivos/);
    assert.match(h, /PDF, JPG ou PNG/);
    assert.match(h, /Enviar arquivos/);
    assert.match(h, /type="file"/);
    assert.doesNotMatch(h, /<button[^>]*disabled=""[^>]*>[^<]*Enviar arquivos/); // Enviar nunca desabilitado (skill forms)
    assert.match(h, /aria-live="polite"/);
    assert.match(h, /capture="environment"/); // câmera no celular
    assert.match(h, /Tirar foto do documento/);
    assert.match(h, /até 20 MB/);
    assert.match(h, /type="radio"/);
    assert.match(h, /Falta enviar · obrigatório/);
    assert.match(h, /Precisa enviar de novo/);
    assert.match(h, /0 de 2 documentos enviados/);
  });
  it('Enviando: barra com 60% e aria-live', async () => {
    const upload: UploadState = { busy: true, itemId: FIXTURE.itemIds[0], files: [{ id: 'a', name: 'Contrato.pdf', size: 10, mime: 'application/pdf', status: 'sending', phase: 'uploading', progress: 0.6 }] };
    const h = html(<UploadView load={await ready()} upload={upload} />);
    assert.match(h, /Contrato\.pdf/);
    assert.match(h, /role="progressbar"[^>]*aria-valuenow="60"/);
    assert.match(h, /Enviando… 60%/);
    assert.match(h, /Enviando 0 de 1\. Não feche esta tela/);
    assert.match(h, /aria-busy="true"/);
  });
  it('Erro: mensagem, código de suporte e Tentar novamente', async () => {
    const upload: UploadState = { busy: false, itemId: FIXTURE.itemIds[0], files: [{ id: 'a', name: 'Contrato.pdf', size: 10, mime: 'application/pdf', status: 'error', progress: 0.3, error: { kind: 'network', requestId: 'req-9' } }] };
    const h = html(<UploadView load={await ready()} upload={upload} />);
    assert.match(h, /Não foi possível enviar Contrato\.pdf/);
    assert.match(h, /Verifique sua conexão e tente novamente/);
    assert.match(h, /req-9/);
    assert.match(h, /Tentar novamente/);
  });
  it('Carregando / vazio / erro de carga', () => {
    assert.match(html(<UploadView load={{ status: 'loading' }} upload={base} />), /aria-busy="true"/);
    assert.match(html(<UploadView load={{ status: 'empty' }} upload={base} />), /Não há nada para enviar agora/);
    assert.match(html(<UploadView load={{ status: 'error', error: { kind: 'server', requestId: 'r' } }} upload={base} onRetryLoad={() => undefined} />), /Não foi possível abrir seus pedidos[\s\S]*Tentar novamente/);
  });
  it('arquivo inválido localmente (tipo) com motivo e remover; item rejeitado mostra motivo', async () => {
    const upload: UploadState = { busy: false, itemId: FIXTURE.itemIds[1], files: [{ id: 'a', name: 'x.exe', size: 5, mime: '', status: 'invalid', progress: 0, localProblem: 'type' }] };
    const h = html(<UploadView load={await ready()} upload={upload} />);
    assert.match(h, /não é PDF, JPG ou PNG/);
    assert.match(h, /Remover/);
    assert.match(h, /Motivo: Imagem cortada/);
  });
});

describe('Upload: estados novos', () => {
  it('sucesso: todos enviados mostra cartão de confirmação e Voltar', async () => {
    const upload: UploadState = { busy: false, itemId: FIXTURE.itemIds[0], files: [{ id: 'a', name: 'RG.pdf', size: 2048, mime: 'application/pdf', status: 'done', progress: 1 }] };
    const h = html(<UploadView load={await ready()} upload={upload} onBack={() => undefined} />);
    assert.match(h, /Arquivos enviados/);
    assert.match(h, /Voltar ao acompanhamento/);
    assert.match(h, /2 KB/);
    assert.doesNotMatch(h, /Enviar arquivos/);
  });
  it('vazio com Voltar quando veio do acompanhamento', () => {
    const h = html(<UploadView load={{ status: 'empty' }} upload={base} onBack={() => undefined} />);
    assert.match(h, /Voltar ao acompanhamento/);
  });
  it('arquivo na fila mostra tamanho e Remover com nome acessível', async () => {
    const upload: UploadState = { busy: false, itemId: FIXTURE.itemIds[0], files: [{ id: 'a', name: 'Foto.jpg', size: 3 * 1024 * 1024, mime: 'image/jpeg', status: 'queued', progress: 0 }] };
    const h = html(<UploadView load={await ready()} upload={upload} />);
    assert.match(h, /3,0 MB/);
    assert.match(h, /aria-label="Remover: Foto\.jpg"/);
    assert.match(h, /Pronto para enviar/);
  });
});

describe('loadUpload (EP-POR-003/004)', () => {
  it('lista vazia -> empty', async () => {
    const api = new MockPortalApi();
    api.requests = [];
    assert.equal((await loadUpload(api)).status, 'empty');
  });
  for (const [status, kind] of [[401, 'session'], [404, 'not_found'], [429, 'rate_limited'], [503, 'server']] as const) {
    it(`${status} -> ${kind}`, async () => {
      const api = new MockPortalApi();
      api.failNext('listRequests', new ApiError(status));
      const r = await loadUpload(api);
      assert.equal(r.status === 'error' && r.error.kind, kind);
    });
  }
});

describe('UploadController: envio', () => {
  it('ok: init -> PUT na URL assinada -> complete, com Idempotency-Key distintas e progresso', async () => {
    const { api, uploader, ctl } = setup();
    const seen: number[] = [];
    ctl.subscribe(() => seen.push(ctl.state.files[0]?.progress ?? 0));
    ctl.add([pdf()]);
    await ctl.start();
    assert.equal(ctl.state.files[0]!.status, 'done');
    assert.deepEqual(api.calls.map((c) => c.op), ['initUpload', 'completeUpload']);
    const keys = api.calls.map((c) => c.idempotencyKey);
    assert.ok(keys.every((k) => k && k.length >= 8));
    assert.notEqual(keys[0], keys[1]);
    assert.equal(uploader.puts.length, 1);
    assert.match(uploader.puts[0]!.url, /^https:\/\//);
    assert.ok(seen.some((p) => p > 0 && p < 1));
    assert.equal(statusSummary(ctl.state), 'Recebemos 1 arquivo(s). O escritório vai conferir e avisar você. (texto provisório · VERIFICAR MSG)');
  });
  it('erro no PUT: arquivo em erro; retry recomeça com NOVAS chaves e conclui', async () => {
    const { api, uploader, ctl } = setup();
    uploader.failNext(new NetworkError());
    ctl.add([pdf()]);
    await ctl.start();
    assert.equal(ctl.state.files[0]!.status, 'error');
    assert.equal(ctl.state.files[0]!.error?.kind, 'network');
    await ctl.retry(ctl.state.files[0]!.id);
    assert.equal(ctl.state.files[0]!.status, 'done');
    const inits = api.calls.filter((c) => c.op === 'initUpload');
    assert.equal(inits.length, 2);
    assert.notEqual(inits[0]!.idempotencyKey, inits[1]!.idempotencyKey);
  });
  it('erro em complete: retry reaproveita o upload e a MESMA chave (sem novo PUT)', async () => {
    const { api, uploader, ctl } = setup();
    api.failNext('completeUpload', new ApiError(503, { requestId: 'r5' }));
    ctl.add([pdf()]);
    await ctl.start();
    assert.equal(ctl.state.files[0]!.error?.kind, 'server');
    await ctl.retry(ctl.state.files[0]!.id);
    assert.equal(ctl.state.files[0]!.status, 'done');
    const completes = api.calls.filter((c) => c.op === 'completeUpload');
    assert.equal(completes.length, 2);
    assert.equal(completes[0]!.idempotencyKey, completes[1]!.idempotencyKey);
    assert.equal(api.calls.filter((c) => c.op === 'initUpload').length, 1);
    assert.equal(uploader.puts.length, 1);
  });
  it('429 e 401 no init: para a fila (arquivos seguintes continuam na fila, rascunho preservado)', async () => {
    for (const status of [429, 401]) {
      const { api, ctl } = setup();
      api.failNext('initUpload', new ApiError(status));
      ctl.add([pdf('a.pdf'), pdf('b.pdf')]);
      await ctl.start();
      assert.deepEqual(ctl.state.files.map((f) => f.status), ['error', 'queued']);
    }
  });
  it('413/422 em um arquivo não derruba os demais (erro parcial no item)', async () => {
    const { api, ctl } = setup();
    api.failNext('initUpload', new ApiError(413));
    ctl.add([pdf('a.pdf'), pdf('b.pdf')]);
    await ctl.start();
    assert.deepEqual(ctl.state.files.map((f) => f.status), ['error', 'done']);
    assert.equal(ctl.state.files[0]!.error?.kind, 'rejected');
  });
  it('validação de UX: só PDF/JPG/PNG, tamanho e vazio; inválidos nunca são enviados', async () => {
    assert.equal(checkFile({ name: 'a.pdf', size: 1, type: 'application/pdf' }).problem, undefined);
    assert.equal(checkFile({ name: 'a.JPG', size: 1, type: '' }).mime, 'image/jpeg');
    assert.equal(checkFile({ name: 'a.png', size: 1, type: 'image/png' }).problem, undefined);
    assert.equal(checkFile({ name: 'a.gif', size: 1, type: 'image/gif' }).problem, 'type');
    assert.equal(checkFile({ name: 'a.docx', size: 1, type: '' }).problem, 'type');
    assert.equal(checkFile({ name: 'a.pdf', size: MAX_FILE_BYTES + 1, type: 'application/pdf' }).problem, 'size');
    assert.equal(checkFile({ name: 'a.pdf', size: 0, type: 'application/pdf' }).problem, 'empty');
    const { api, ctl } = setup();
    ctl.add([{ name: 'a.gif', size: 1, type: 'image/gif', blob: new Blob(['x']) }]);
    await ctl.start();
    assert.equal(ctl.state.files[0]!.status, 'invalid');
    assert.equal(api.calls.length, 0);
  });
  it('init leva sha256 hex de 64 chars e só campos do contrato; sem tenant', async () => {
    const { ctl } = setup();
    let body: Record<string, unknown> | undefined;
    const api = new MockPortalApi();
    const orig = api.initUpload.bind(api);
    api.initUpload = (r, i, b, k) => ((body = b as never), orig(r, i, b, k));
    const c2 = new UploadController({ api, uploader: new MockSignedUploader(), newId: () => 'k-12345678', sha256Hex: sha256HexOfBlob }, FIXTURE.requestId);
    c2.setItem(FIXTURE.itemIds[0]!);
    c2.add([pdf()]);
    await c2.start();
    assert.match(String(body?.['sha256']), /^[0-9a-f]{64}$/);
    assert.deepEqual(Object.keys(body!).sort(), ['fileName', 'mimeType', 'requestItemId', 'sha256', 'sizeBytes']);
    void ctl;
  });
  it('sem item selecionado não envia', async () => {
    const api = new MockPortalApi();
    const c = new UploadController({ api, uploader: new MockSignedUploader(), newId: () => 'k-12345678', sha256Hex: sha256HexOfBlob }, FIXTURE.requestId);
    c.add([pdf()]);
    await c.start();
    assert.equal(api.calls.length, 0);
  });
});
