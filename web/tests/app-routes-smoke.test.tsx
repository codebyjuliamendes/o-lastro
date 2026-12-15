import './casos-register-css';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { appStore } from '../src/app/domain/store';
import { buildSeed } from '../src/app/domain/seed';
import { ROUTES } from '../src/app/screens/routes';
import type { Role } from '../src/app/domain/types';

/**
 * Fumaça: renderiza TODA rota registrada, para cada papel permitido, com os parâmetros tirados da seed.
 * Pega exceção em render, rota duplicada/sombreada e rota sem papel. Não substitui conferência visual no navegador.
 */
const seed = buildSeed();
const caso = seed.cases[0]!;
const doc = seed.documents.find((d) => d.caseId === caso.id)!;
const PARAMS: Record<string, string> = { id: caso.id, caseId: caso.id, docId: doc.id, draftId: seed.drafts[0]!.id, id_: caso.id };

function fill(path: string): { params: Record<string, string>; url: string } {
  const params: Record<string, string> = {};
  const url = path
    .split('/')
    .map((seg) => {
      if (!seg.startsWith(':')) return seg;
      const v = PARAMS[seg.slice(1)];
      assert.ok(v, `parâmetro desconhecido na rota ${path}: ${seg}`);
      params[seg.slice(1)] = v;
      return v;
    })
    .join('/');
  return { params, url };
}

test('toda rota tem papel e título; nenhum path repetido', () => {
  const paths = ROUTES.map((r) => r.path);
  assert.equal(new Set(paths).size, paths.length, 'path duplicado');
  for (const r of ROUTES) {
    assert.ok(r.roles.length > 0, `${r.path} sem papéis`);
    assert.ok(r.title.trim(), `${r.path} sem título`);
  }
});

test('todas as rotas renderizam para cada papel permitido', () => {
  const roles: Role[] = ['adm', 'adv', 'apo', 'ops'];
  let n = 0;
  for (const route of ROUTES) {
    const { params, url } = fill(route.path);
    for (const role of roles.filter((r) => route.roles.includes(r))) {
      const member = seed.members.find((m) => m.role === role)!;
      appStore.switchUser(member.id);
      const html = renderToStaticMarkup(route.render(params));
      assert.ok(html.length > 50, `${url} (${role}) renderizou vazio`);
      n++;
    }
  }
  assert.ok(n > 20, `poucas combinações renderizadas: ${n}`);
});
