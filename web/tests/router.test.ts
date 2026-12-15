import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { matchRoute, resolve, type RouteDef } from '../src/app/router';

const route = (path: string): RouteDef => ({ path, title: path, roles: ['adv'], render: () => null });

describe('roteador por hash', () => {
  it('casa caminho fixo e extrai parâmetros', () => {
    assert.deepEqual(matchRoute('/casos/:id', '/casos/case_28'), { id: 'case_28' });
    assert.deepEqual(matchRoute('/inicio', '/inicio'), {});
  });

  it('número de segmentos ou texto fixo diferente não casa', () => {
    assert.equal(matchRoute('/casos/:id', '/casos'), null);
    assert.equal(matchRoute('/casos/:id', '/casos/a/b'), null);
    assert.equal(matchRoute('/agenda', '/prazos'), null);
  });

  it('decodifica o parâmetro (acento e espaço)', () => {
    assert.deepEqual(matchRoute('/casos/:id', '/casos/Jos%C3%A9%20Silva'), { id: 'José Silva' });
  });

  it('`%` malformado no endereço não lança: a rota simplesmente não casa', () => {
    assert.doesNotThrow(() => matchRoute('/casos/:id', '/casos/%E0%A4%A'));
    assert.equal(matchRoute('/casos/:id', '/casos/%E0%A4%A'), null);
    assert.equal(matchRoute('/casos/:id', '/casos/%'), null);
  });

  it('resolve devolve a primeira rota que casa e null quando nenhuma casa', () => {
    const routes = [route('/casos/novo'), route('/casos/:id')];
    assert.equal(resolve(routes, '/casos/novo')?.route.path, '/casos/novo');
    assert.equal(resolve(routes, '/casos/x')?.params.id, 'x');
    assert.equal(resolve(routes, '/casos/%E0%A4%A'), null);
    assert.equal(resolve(routes, '/nada'), null);
  });
});
