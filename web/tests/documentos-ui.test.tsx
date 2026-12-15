import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { appStore } from '../src/app/domain/store';
import { AnaliseTab } from '../src/app/screens/documentos/AnaliseTab';
import { DocumentViewer } from '../src/app/screens/documentos/DocumentViewer';
import { DocumentosTab } from '../src/app/screens/documentos/DocumentosTab';
import { ReviewQueue } from '../src/app/screens/documentos/ReviewQueue';

const html = (n: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(n);
const seed = appStore.getState();
const caseOf = (frag: string) => seed.cases.find((c) => c.title.includes(frag))!;

describe('Aba Documentos', () => {
  it('lista documentos, aviso de texto oculto e ações', () => {
    const c = caseOf('Carlos');
    const h = html(<DocumentosTab caseId={c.id} />);
    assert.match(h, /TRCT-carlos\.pdf/);
    assert.match(h, /Texto oculto detectado: não enviado à IA/);
    assert.match(h, /Conferir documento/);
    assert.match(h, /Pedir reenvio/);
    assert.match(h, /Ver documento/);
    assert.match(h, /scope="col"/);
  });
  it('caso inexistente: estado vazio', () => {
    assert.match(html(<DocumentosTab caseId="nao-existe" />), /Caso não encontrado/);
  });
});

describe('Aba Análise (triagem citada)', () => {
  it('selo da IA, contagem e chip com documento e página; sem conferir não aparece como aprovado', () => {
    const c = caseOf('Carlos');
    const h = html(<AnaliseTab caseId={c.id} />);
    assert.match(h, /Sugestão da IA: confira antes de usar/);
    assert.match(h, /campos? (falta|faltam) conferir/);
    assert.match(h, /CTPS-carlos\.pdf · p\. 1/);
    assert.match(h, /Confirmar/);
    assert.match(h, /Sugerido, não conferido/);
  });
});

describe('Visualizador com visão de fonte', () => {
  it('renderiza a página sintética e os campos do documento', () => {
    const f = seed.facts.find((x) => x.evidence)!;
    const h = html(<DocumentViewer caseId={f.caseId} docId={f.documentId} />);
    assert.match(h, /Página 1 de/);
    assert.match(h, /Campos extraídos deste documento/);
    assert.match(h, /app-split/);
    assert.match(h, /Sugestão da IA: confira antes de usar/);
  });
  it('documento de outro caso não é exibido', () => {
    const f = seed.facts[0]!;
    const other = seed.cases.find((c) => c.id !== f.caseId)!;
    assert.match(html(<DocumentViewer caseId={other.id} docId={f.documentId} />), /Documento não encontrado/);
  });
});

describe('Fila de conferência', () => {
  it('lista documentos pendentes com links', () => {
    const h = html(<ReviewQueue />);
    assert.match(h, /Fila de conferência/);
    assert.match(h, /href="#\/casos\/[^"]+\/documentos\/[^"]+"/);
  });
});
