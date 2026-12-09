// PEND-V-80: 501 deliberado não gera log `unhandled_error`; 500 inesperado continua gerando (PEND-V-59c).
import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { ArgumentsHost, HttpException } from '@nestjs/common';
import { ProblemFilter } from '../../src/shared/problem';

const host = () => {
  const out: { status?: number } = {};
  const res = { status: (s: number) => ((out.status = s), res), type: () => res, setHeader: () => res, json: () => res, send: () => res, header: () => res };
  const h = { switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ requestId: 'r1' }) }) } as unknown as ArgumentsHost;
  return { h, out };
};

describe('ProblemFilter: 501 não é unhandled_error', () => {
  it('501 não loga; 500 loga', () => {
    const spy = mock.method(console, 'error', () => undefined);
    const f = new ProblemFilter();
    f.catch(new HttpException('x', 501), host().h);
    assert.equal(spy.mock.callCount(), 0);
    f.catch(new Error('boom'), host().h);
    assert.equal(spy.mock.callCount(), 1);
    spy.mock.restore();
  });
});
