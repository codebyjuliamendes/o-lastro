// Portas cujo adaptador pode ser um DOUBLE, resolvidas do contêiner, para o `assertNoDoubles` do boot (main e worker usam a MESMA lista).
import { INestApplicationContext } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { isDouble } from './shared/production-guard';
import { MALWARE_SCANNER } from './modules/documents/storage.port';
import { DRAFTING_LLM } from './modules/drafts/drafting-llm.double';
import { SUMMARY_LLM } from './modules/summaries/summary-llm.double';
import { OBJECT_STORAGE } from './modules/documents/storage.port';
import { CHANNEL_PORT } from './modules/messaging/channel.port';
import { CONSENT_PORT } from './modules/messaging/consent.port';
import { PROVIDER_POLICY } from './modules/ai-gateway/provider-policy.port';
import { OCR_ENGINE } from './modules/extraction/ocr.port';
import { NATIVE_TEXT_READER } from './modules/extraction/native-text.port';
import { LLM_GATEWAY } from './modules/ai-gateway/llm-gateway.port';
import { LEGAL_RESEARCH } from './modules/research/legal-research.port';
import { COURT_LOOKUP } from './modules/court-lookup/court-lookup.port';

export function doublePorts(app: INestApplicationContext): Record<string, unknown> {
  return {
    storage: app.get(OBJECT_STORAGE, { strict: false }),
    channel: app.get(CHANNEL_PORT, { strict: false }),
    consent: app.get(CONSENT_PORT, { strict: false }),
    providerPolicy: app.get(PROVIDER_POLICY, { strict: false }),
    ocr: app.get(OCR_ENGINE, { strict: false }),
    nativeText: app.get(NATIVE_TEXT_READER, { strict: false }),
    llm: app.get(LLM_GATEWAY, { strict: false }),
    legalResearch: app.get(LEGAL_RESEARCH, { strict: false }),
    courtLookup: app.get(COURT_LOOKUP, { strict: false }),
    malwareScanner: app.get(MALWARE_SCANNER, { strict: false }),
    draftingLlm: app.get(DRAFTING_LLM, { strict: false }),
    summaryLlm: app.get(SUMMARY_LLM, { strict: false }),
    ...discoveredDoubles(app),
  };
}

/**
 * Rede de segurança: qualquer provider vivo que declare `isDouble` entra no guard, mesmo sem porta nomeada acima (double novo nunca passa em silêncio).
 * Cobre: instância estática, instância EMBRULHADA (propriedade de outro provider, 1 nível) e provider TRANSIENT/REQUEST (sem instância no contêiner:
 * a CLASSE declara `static isDouble`; teste de CI garante que toda classe de *.double.ts a declara). `new` de double dentro de classe é barrado por teste de CI.
 */
export function discoveredDoubles(app: INestApplicationContext): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const mod of app.get(ModulesContainer, { strict: false }).values())
    for (const w of mod.providers.values()) {
      const inst = (w as { instance?: unknown }).instance;
      const meta = (w as { metatype?: unknown }).metatype;
      const name = (inst as object | undefined)?.constructor?.name ?? (typeof meta === 'function' ? meta.name : String(w.name));
      if (isDouble(inst)) out[`discovered:${name}`] = inst;
      else if (isDouble(meta)) out[`discovered:class:${name}`] = meta;
      else if (typeof inst === 'object' && inst !== null) for (const [k, v] of Object.entries(inst)) if (isDouble(v)) out[`discovered:${name}.${k}`] = v;
    }
  return out;
}
