# Testes: como e o que falta

## Camadas

| Camada | Onde | Como roda | O que prova |
|---|---|---|---|
| Backend (unit, db, integração, isolamento, governança, contrato) | `tests/` na raiz | `npm run verify` na raiz | RI-1..7 no banco e na API |
| Front: lógica pura e render estático | `web/tests/*-logic.test.ts`, `*-render.test.tsx` | `npm test` em `web/` | regras do mock, texto e ARIA do HTML renderizado |
| Front: interação (clique, teclado, foco) | `web/tests/interacao-*.test.tsx` | `npm test` em `web/` | comportamento no DOM, sem navegador |

## Testes de interação (web/)

- Ferramenta: `jsdom` + `@testing-library/react` + `@testing-library/user-event`, versões EXATAS no `web/package.json` (só devDependencies). Escolha "chata": é o conjunto mais usado e documentado para React, roda dentro do `node --test` que já existia, sem navegador e sem processo extra (memória apertada, CI barato). `npm audit --audit-level=high` limpo.
- `web/tests/dom-env.ts` monta o DOM global e deve ser o PRIMEIRO import do teste. Cada arquivo roda em processo próprio, então o DOM não vaza entre arquivos. jsdom exige Node `^22.22.2 || ^24.15`.
- Cobertura atual: roteador por hash (clique, voltar/avançar, hash malformado, rota sem acesso); barra superior e menu de perfil (abrir, Esc, devolução de foco, clique fora, sair); `Dialog` (foco preso, Tab/Shift+Tab, Esc); Configurações como modo próprio e lateral por teclado; `Field` (aria-describedby/aria-invalid ao errar e ao corrigir); tema (persistência, valor inválido, armazenamento bloqueado); RI-1/RI-3/RI-4 vistos pela interface (IA só propõe, aprovar exige pessoa com permissão e confirmação marcada, prazo processual só por clique humano, exportação só da última versão aprovada e selada).
- Regras: nunca use `assert.equal` com nós do DOM (em falha, o diff de um nó jsdom trava o processo): compare com `===` dentro de `assert.ok`. Não mocke a regra; mexa no `appStore` real e confira o estado e a trilha de auditoria.
- Primeira execução a frio pode levar dezenas de segundos só para carregar o jsdom (antivírus no Windows); depois cai para segundos.

## Lacunas que continuam (front)

- Sem navegador real: layout, foco visível, contraste, `offsetParent`/visibilidade (o ambiente de teste a simula), `prefers-*`, impressão e PWA/service worker não são cobertos. Falta uma rodada E2E enxuta (Playwright, poucos fluxos) quando houver necessidade e RAM no CI.
- Telas fora dos fluxos acima (financeiro, comunicação, modelos, mobile, portal do cliente) seguem só com render estático + lógica; interação delas ainda não foi testada.
- Teste visual/regressão de pixels e verificação automática de acessibilidade (axe) não existem.
- O mock não tem backend: RI-1..7 reais só são provados nos testes do backend.
