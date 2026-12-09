import { createHash } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { CitationVerdict, CitationVerifier } from './citation-verifier.port';
import { LEGAL_RESEARCH, LegalKind, LegalResearchPort } from './legal-research.port';

export const VERIFIER_ID = 'citation-verifier@v0';
export const CITATION_VERIFIER_OPTIONS = Symbol('CITATION_VERIFIER_OPTIONS');
export interface CitationVerifierOptions {
  /** teto de espera da fonte externa; estourou = `unverified` (nunca presumir válida) e a chave sai do inflight */
  timeoutMs?: number;
  /** teto de consultas SIMULTÂNEAS à fonte externa (as demais esperam na fila); padrão 4 (`CITATION_SOURCE_MAX_CONCURRENCY`) */
  maxConcurrent?: number;
  /**
   * allowlist de hosts do `officialUrl` (`CITATION_SOURCE_ALLOWED_HOSTS`, separados por vírgula). Configurada: host fora da lista = `unverified`.
   * Sem lista, vale só https sem credenciais (PEND-V-99: a lista dos domínios oficiais reais depende da decisão VER-IA-016).
   */
  allowedHosts?: string[];
}
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

@Injectable()
export class CitationVerifierService implements CitationVerifier {
  /**
   * Cache de veredito por (kind, referência normalizada), em memória por instância: verificado vale 5 min; não verificado 5 s (fonte pode ter voltado);
   * consultas simultâneas da mesma chave dividem UMA chamada externa. Teto de 1000 chaves (descarta a mais antiga). O veredito é da FONTE pública,
   * sem dado do tenant. A gravação do veredito (`record_citation_verdict`) continua por minuta e no banco.
   */
  private readonly cache = new Map<string, { v: CitationVerdict; exp: number }>();
  private readonly inflight = new Map<string, Promise<CitationVerdict>>();
  private readonly timeoutMs: number;
  private readonly maxConcurrent: number;
  private readonly allowedHosts: ReadonlySet<string> | null;
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  constructor(
    @Inject(LEGAL_RESEARCH) private readonly research: LegalResearchPort,
    @Optional() @Inject(CITATION_VERIFIER_OPTIONS) opts?: CitationVerifierOptions,
  ) {
    this.timeoutMs =
      opts?.timeoutMs ?? (/^\d{1,6}$/.test(process.env['CITATION_SOURCE_TIMEOUT_MS'] ?? '') ? Number(process.env['CITATION_SOURCE_TIMEOUT_MS']) : 8_000);
    const conc =
      opts?.maxConcurrent ??
      (/^\d{1,3}$/.test(process.env['CITATION_SOURCE_MAX_CONCURRENCY'] ?? '') ? Number(process.env['CITATION_SOURCE_MAX_CONCURRENCY']) : 4);
    this.maxConcurrent = Math.max(1, conc);
    const hosts = opts?.allowedHosts ?? (process.env['CITATION_SOURCE_ALLOWED_HOSTS'] ?? '').split(',');
    const list = hosts.map((h) => h.trim().toLowerCase()).filter(Boolean);
    this.allowedHosts = list.length > 0 ? new Set(list) : null;
  }

  /** semáforo: no máximo `maxConcurrent` consultas à fonte em voo; o tempo de espera na fila NÃO conta no timeout da consulta */
  private async slot<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) await new Promise<void>((res) => this.waiting.push(res));
    else this.active++;
    try {
      return await fn();
    } finally {
      const next = this.waiting.shift();
      if (next)
        next(); // repassa a vaga
      else this.active--;
    }
  }

  /** https, sem credenciais, porta padrão e (se configurada) host na allowlist */
  private officialUrlOk(u: string): boolean {
    let url: URL;
    try {
      url = new URL(u);
    } catch {
      return false;
    }
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return false;
    return this.allowedHosts === null || this.allowedHosts.has(url.hostname.toLowerCase());
  }

  /** descarta o cache (testes e operação) */
  clearCache(): void {
    this.cache.clear();
  }

  verify(kind: LegalKind, reference: string): Promise<CitationVerdict> {
    const key = `${kind}|${norm(reference)}`;
    const hit = this.cache.get(key);
    if (hit && hit.exp > Date.now()) return Promise.resolve(hit.v);
    const running = this.inflight.get(key);
    if (running) return running;
    const p = this.resolve(kind, reference)
      .then((v) => {
        this.cache.set(key, { v, exp: Date.now() + (v.status === 'verified' ? 300_000 : 5_000) });
        while (this.cache.size > 1000) this.cache.delete(this.cache.keys().next().value as string);
        return v;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  private async resolve(kind: LegalKind, reference: string): Promise<CitationVerdict> {
    const ref = reference.trim();
    if (!ref || ref.length > 500) return { status: 'unverified', verifier: VERIFIER_ID };
    let rec;
    try {
      rec = await this.slot(() => this.withTimeout((signal) => this.research.resolve(kind, ref, { signal })));
    } catch {
      return { status: 'unverified', verifier: VERIFIER_ID }; // fonte indisponível: NUNCA presumir válida
    }
    // a fonte precisa devolver o MESMO tipo, endereço oficial e a forma canônica da citação escrita (sem aproximação)
    if (!rec || rec.kind !== kind || !rec.officialUrl || !this.officialUrlOk(rec.officialUrl) || !rec.sourceRef || norm(rec.canonicalCitation) !== norm(ref))
      return { status: 'unverified', verifier: VERIFIER_ID };
    return {
      status: 'verified',
      sourceRef: rec.sourceRef,
      sourceSha256: createHash('sha256').update(`${rec.sourceRef}|${rec.canonicalCitation}|${rec.excerpt}`).digest(),
      officialUrl: rec.officialUrl,
      canonicalCitation: rec.canonicalCitation,
      verifier: VERIFIER_ID,
    };
  }

  /** a fonte externa pode pendurar: sem teto, a requisição e o `inflight` da chave ficariam presos para sempre; o estouro ABORTA o signal da chamada */
  private withTimeout<T>(start: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const ac = new AbortController();
    let t: NodeJS.Timeout;
    const p = start(ac.signal);
    p.catch(() => undefined); // abortada/rejeitada depois do timeout: sem unhandledRejection
    return Promise.race([
      p,
      new Promise<never>((_, rej) => {
        t = setTimeout(() => {
          ac.abort();
          rej(new Error('source_timeout'));
        }, this.timeoutMs);
      }),
    ]).finally(() => clearTimeout(t));
  }
}
