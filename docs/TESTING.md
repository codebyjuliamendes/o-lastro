# Estratégia de testes e CI

Regra de ouro (CLAUDE.md): só dados sintéticos; nenhum segredo, provedor real ou chamada externa nos testes. As regras RI-1..RI-7 têm teste que falha se forem quebradas.

## Pirâmide do Lastro

| Camada | O que prova | Onde | Banco? | Bloqueia PR? |
|---|---|---|---|---|
| Estático | tipos (tsc strict), eslint, prettier, fronteiras entre módulos (dependency-cruiser), lint de migrações (`lint:migrations`) e de catálogo (`lint:catalog`) | backend, web | catálogo sim | Sim |
| Unit | regra pura: Índice de Preparação determinístico (RI-6), prazos (RI-4), roteador, `Field`, citações | `tests/unit`, `web/tests` | Não | Sim |
| Banco | migrações do zero (65), constraints, RLS, trilha de auditoria imutável (RI-5), versões | `tests/db` | Postgres 16 | Sim |
| Integração | HTTP real contra o banco: autorização, idempotência, If-Match, fila e worker | `tests/integration` | Postgres 16 | Sim |
| Isolamento | um tenant jamais enxerga outro (RI-7) | `tests/isolation` | Postgres 16 | Sim (crítico) |
| Governança | IA nunca aprova/assina/protocola (RI-1), toda citação tem documento + página (RI-2), exportar só versão aprovada (RI-3) | `tests/governance` | Postgres 16 | Sim (crítico) |
| Contrato | rotas implementadas respondem conforme `contracts/openapi/v1.yaml` | `tests/contract` | Postgres 16 | Sim |
| Front, componentes | render por tela e papel, estados vazio/erro, 350+ testes | `web/tests` | Não | Sim |
| Front, interação | clique, teclado, foco, diálogos, tema; RI-1/RI-3/RI-4 vistas pela UI (jsdom, sem navegador) | `web/tests/interacao-*.test.tsx` | Não | Sim |
| Front, navegador real | axe + rolagem horizontal, 4 papéis x 3 temas x 1280/390 px (564 páginas) | Playwright local (script fora do repo) | Não | Não: manual por enquanto |

## O que roda em cada PR (`.github/workflows/ci.yml`)

Três trilhas independentes e paralelas: `web`, `backend` (sem banco, rápido) e `banco` (Postgres 16 em contêiner descartável, `DB_MODE=docker`). `npm ci --ignore-scripts`, versões exatas do lockfile, `npm audit --audit-level=high` (high/critical quebram). Cancelamento de execuções antigas do mesmo ramo. Permissão mínima (`contents: read`), sem segredos.

## Testes de interação (web/)

- Ferramenta: `jsdom` + `@testing-library/react` + `@testing-library/user-event`, versões EXATAS no `web/package.json` (só devDependencies). Escolha "chata": é o conjunto mais usado e documentado para React, roda dentro do `node --test` que já existia, sem navegador e sem processo extra (memória apertada, CI barato). `npm audit --audit-level=high` limpo.
- `web/tests/dom-env.ts` monta o DOM global e deve ser o PRIMEIRO import do teste. Cada arquivo roda em processo próprio, então o DOM não vaza entre arquivos. jsdom exige Node `^22.22.2 || ^24.15`.
- Cobertura atual: roteador por hash (clique, voltar/avançar, hash malformado, rota sem acesso); barra superior e menu de perfil (abrir, Esc, devolução de foco, clique fora, sair); `Dialog` (foco preso, Tab/Shift+Tab, Esc); Configurações como modo próprio e lateral por teclado; `Field` (aria-describedby/aria-invalid ao errar e ao corrigir); tema (persistência, valor inválido, armazenamento bloqueado); RI-1/RI-3/RI-4 vistos pela interface (IA só propõe, aprovar exige pessoa com permissão e confirmação marcada, prazo processual só por clique humano, exportação só da última versão aprovada e selada).
- Regras: nunca use `assert.equal` com nós do DOM (em falha, o diff de um nó jsdom trava o processo): compare com `===` dentro de `assert.ok`. Não mocke a regra; mexa no `appStore` real e confira o estado e a trilha de auditoria.
- Primeira execução a frio pode levar dezenas de segundos só para carregar o jsdom (antivírus no Windows); depois cai para segundos.

## Metas

- Isolamento e governança: 100% verdes, sem `skip`/`todo` novo sem registro em PENDENCIAS.
- Toda regra RI nova entra com teste vermelho primeiro.
- Bug corrigido ganha teste que reproduz o bug (exemplos: roteador com `%`, `Field` com aria).
- Cobertura numérica NÃO é meta ainda: medir só depois de o backend ter volume; hoje o critério é "cada RI e cada rota do contrato têm teste".

## Lacunas conhecidas

1. Sem E2E no CI: a varredura axe/Playwright roda só na máquina da fundadora; levar ao CI exige subir o Vite e o Chrome no runner (próximo passo, não bloqueante).
2. Interação só é coberta no jsdom (sem layout, foco visível, contraste, PWA/service worker); telas de financeiro, comunicação, modelos, mobile e portal do cliente ainda só têm render estático + lógica. Falta uma rodada E2E enxuta (Playwright, poucos fluxos) e axe no CI.
3. Sem teste de carga nem de restauração de backup (Fase 6, depende do provedor).
4. Ações de terceiros no CI estão fixadas por tag principal (`@v4`/`@v5`); fixar por SHA é endurecimento pendente.
5. Proteção de branch (exigir os três jobs verdes antes do merge) é configuração do GitHub e depende da dona do repositório.
