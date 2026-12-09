// 2ª rodada dos revisores (PEND-V-97): rate limit (evicção, IPv4 mapeado hexa), guard @Costly (classe + falha fechada) e descoberta de doubles. Sem banco.
// TESTE VERMELHO DE ASSERÇÃO PRIMEIRO (rodado antes das correções).
import 'reflect-metadata';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Injectable, Scope } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { FixedWindowLimiter, clientKey } from '../../src/shared/rate-limit';
import { Costly, CostlyRouteGuard } from '../../src/modules/authz/costly-route.guard';
import { discoveredDoubles } from '../../src/runtime-ports';
import { RecordingChannel } from '../../src/modules/messaging/channel.double';
import { isDouble } from '../../src/shared/production-guard';

describe('rate limit: evicção não zera contadores de chaves bloqueadas', () => {
  it('varrer milhares de chaves novas (/64s) não libera a chave já bloqueada', () => {
    const t = 1_000;
    const l = new FixedWindowLimiter({ windowMs: 60_000, max: 3, maxKeys: 50, now: () => t });
    for (let i = 0; i < 4; i++) l.check('vitima');
    assert.ok(l.check('vitima') > 0, 'bloqueada');
    for (let i = 0; i < 5_000; i++) l.check(`atacante-${i}`);
    assert.ok(l.check('vitima') > 0, 'continua bloqueada após a varredura');
  });
  it('o teto de chaves continua valendo', () => {
    const l = new FixedWindowLimiter({ windowMs: 60_000, max: 1, maxKeys: 10 });
    for (let i = 0; i < 1_000; i++) l.check(`k${i}`);
    assert.ok((l as unknown as { hits: Map<string, unknown> }).hits.size <= 10);
  });
});

describe('clientKey: IPv4 mapeado em IPv6 na forma hexadecimal', () => {
  it('::ffff:7f00:1, ::ffff:c0a8:1 e a forma expandida viram IPv4', () => {
    assert.equal(clientKey('::ffff:7f00:1'), '127.0.0.1');
    assert.equal(clientKey('::ffff:c0a8:1'), '192.168.0.1');
    assert.equal(clientKey('0:0:0:0:0:ffff:7f00:1'), '127.0.0.1');
    assert.equal(clientKey('::ffff:127.0.0.1'), '127.0.0.1');
  });
});

describe('CostlyRouteGuard: lê handler E classe; sem contexto não passa', () => {
  const ctxOf = (handler: () => void, cls: new () => unknown, ctx?: unknown) =>
    ({
      getHandler: () => handler,
      getClass: () => cls,
      switchToHttp: () => ({ getRequest: () => ({ ctx }), getResponse: () => ({ setHeader: () => undefined }) }),
    }) as never;
  const member = { tenantId: 't1', membershipId: 'm1', userId: null, contactId: null };

  it('@Costly no controller (classe) conta cota', () => {
    @Costly()
    class C {
      m(): void {}
    }
    const g = new CostlyRouteGuard(new Reflector());
    let blocked = 0;
    for (let i = 0; i < 400; i++) {
      try {
        g.canActivate(ctxOf(C.prototype.m, C, member));
      } catch {
        blocked++;
      }
    }
    assert.ok(blocked > 0, 'a cota por membro/tenant deve estourar numa rota @Costly de classe');
  });
  it('@Costly sem contexto é recusado (falha fechada)', () => {
    class C {
      @Costly()
      m(): void {}
    }
    const g = new CostlyRouteGuard(new Reflector());
    assert.throws(
      () => g.canActivate(ctxOf(C.prototype.m, C, undefined)),
      (e: unknown) => (e as { getStatus?: () => number }).getStatus?.() === 401,
    );
  });
  it('rota sem @Costly e sem contexto passa (controle negativo)', () => {
    class C {
      m(): void {}
    }
    assert.equal(new CostlyRouteGuard(new Reflector()).canActivate(ctxOf(C.prototype.m, C, undefined)), true);
  });
});

const walk = (d: string, out: string[] = []): string[] => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
};
const SRC = resolve(__dirname, '..', '..', '..', 'src');

describe('descoberta de doubles: fecha as brechas (embrulhado, transient, new dentro de classe)', () => {
  it('toda classe exportada de *.double.ts declara isDouble na instância E na classe', async () => {
    const files = walk(SRC).filter((f) => f.endsWith('.double.ts'));
    assert.ok(files.length >= 8);
    for (const f of files) {
      const mod = (await import(f.replace(SRC, resolve(__dirname, '..', '..', 'src')).replace(/\.ts$/, '.js'))) as Record<string, unknown>;
      for (const [name, v] of Object.entries(mod)) {
        if (typeof v !== 'function' || !/^class\s/.test(Function.prototype.toString.call(v))) continue;
        const inst = new (v as new (...a: unknown[]) => unknown)();
        assert.equal(isDouble(inst), true, `${name}: instância sem isDouble`);
        assert.equal(isDouble(v), true, `${name}: classe sem isDouble estático (descoberta de provider transient/request)`);
      }
    }
  });

  it('nenhum código fora de módulos/doubles faz `new` de um double (new dentro de classe escapa da descoberta)', () => {
    const names = new Set<string>();
    for (const f of walk(SRC).filter((x) => x.endsWith('.double.ts')))
      for (const m of readFileSync(f, 'utf8').matchAll(/export class (\w+)/g)) names.add(m[1]!);
    const bad: string[] = [];
    for (const f of walk(SRC)) {
      if (f.endsWith('.double.ts') || f.endsWith('.module.ts')) continue;
      const s = readFileSync(f, 'utf8');
      for (const n of names) if (new RegExp(`\\bnew ${n}\\b`).test(s)) bad.push(`${f}: new ${n}`);
    }
    assert.deepEqual(bad, []);
  });

  it('provider TRANSIENT de um double é encontrado (instância indisponível no contêiner)', async () => {
    @Injectable({ scope: Scope.TRANSIENT })
    class Wrapper extends RecordingChannel {}
    const mod = await Test.createTestingModule({ providers: [Wrapper] }).compile();
    const found = Object.keys(discoveredDoubles(mod));
    assert.ok(
      found.some((k) => k.includes('Wrapper')),
      `não descobriu: ${JSON.stringify(found)}`,
    );
  });

  it('double embrulhado (propriedade de outro provider) é encontrado', async () => {
    @Injectable()
    class Holder {
      readonly inner = new RecordingChannel();
    }
    const mod = await Test.createTestingModule({ providers: [Holder] }).compile();
    const found = Object.keys(discoveredDoubles(mod));
    assert.ok(
      found.some((k) => k.includes('Holder')),
      `não descobriu: ${JSON.stringify(found)}`,
    );
  });
});
