// Fronteiras de módulo (doc 02 §7; ARQ-MOD-001/005/006, ARQ-CI-010). Fonte das regras: docs/02 §7. Lint falha o CI.
const PUBLIC = '\\.(port|module|decorator|guard)\\.ts$';
const LLM_PROVIDERS = 'node_modules/(openai|@anthropic-ai/.*|@google/(generative-ai|genai)|@google-cloud/vertexai|cohere-ai|@mistralai/.*|ollama|langchain|@langchain/.*|ai|@aws-sdk/client-bedrock[^/]*)/';
module.exports = {
  forbidden: [
    { name: 'ARQ-MOD-001-sem-interno-de-outro-modulo', severity: 'error',
      comment: 'Um módulo só importa de outro pela superfície pública (*.port.ts, *.module.ts, *.decorator.ts, *.guard.ts).',
      from: { path: '^src/modules/([^/]+)/' },
      to: { path: '^src/modules/([^/]+)/', pathNot: ['^src/modules/$1/', PUBLIC] } },
    { name: 'ARQ-MOD-005-shared-nao-conhece-modulos', severity: 'error',
      from: { path: '^src/shared/' }, to: { path: '^src/modules/' } },
    { name: 'ARQ-MOD-006-driver-de-banco-so-em-shared', severity: 'error',
      comment: 'pg só em src/shared/database*.ts e no bootstrap; repositórios recebem Tx, nunca abrem conexão.',
      from: { pathNot: ['^src/shared/database(\\.module)?\\.ts$', '^src/main\\.ts$', '^src/worker\\.ts$'] }, to: { path: 'node_modules/pg/' } },
    { name: 'ARQ-CI-010-provedor-de-llm-so-no-gateway', severity: 'error',
      comment: 'P-IA-1 aberta: nenhum SDK de provedor de LLM; quando existir, só dentro de src/modules/ai-gateway.',
      from: { pathNot: '^src/modules/ai-gateway/' }, to: { path: LLM_PROVIDERS } },
    { name: 'sem-ciclos', severity: 'error', from: {}, to: { circular: true } },
    { name: 'sem-orfaos-de-producao', severity: 'warn', from: { orphan: true, path: '^src/', pathNot: ['^src/main\\.ts$', '^src/worker\\.ts$', '^src/modules/ai-gateway/'] }, to: {} },
  ],
  options: { tsConfig: { fileName: 'tsconfig.json' }, doNotFollow: { path: 'node_modules' }, exclude: { path: '^(dist|node_modules)/' }, enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'require', 'node', 'default'] } },
};
