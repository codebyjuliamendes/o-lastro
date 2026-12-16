import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AiPolicyScreen } from '../src/app/screens/admin/AiPolicyScreen';
import { AuditScreen } from '../src/app/screens/admin/AuditScreen';
import { IndicatorsScreen } from '../src/app/screens/admin/IndicatorsScreen';
import { OnboardingScreen } from '../src/app/screens/admin/OnboardingScreen';
import { TemplatesScreen } from '../src/app/screens/admin/TemplatesScreen';
import { UsersScreen } from '../src/app/screens/admin/UsersScreen';

const html = (n: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(n);

describe('Telas do administrador (renderização estática)', () => {
  it('Auditoria: somente leitura, frase da regra, hash e ator por tipo', () => {
    const h = html(<AuditScreen />);
    assert.match(h, /A trilha é somente de inclusão: correções geram novo registro\./);
    assert.match(h, /Verificar integridade da cadeia/);
    assert.match(h, /Exportar vista em CSV/);
    assert.match(h, /anterior: /);
    assert.match(h, /IA: IA \(assistente\)/);
    assert.match(h, /Pessoa: /);
    assert.doesNotMatch(h, /Editar|Apagar|Excluir/);
    assert.ok((h.match(/<th scope="col"/g) ?? []).length >= 5);
  });
  it('Usuários: matriz de permissões e regra do apoio', () => {
    const h = html(<UsersScreen />);
    assert.match(h, /Apoio nunca aprova minuta\./);
    assert.match(h, /Pode aprovar minuta/);
    assert.match(h, /Convidar pessoa/);
  });
  it('Fluxos e checklists: aviso, seção de não habilitados e sem botão de habilitar', () => {
    const h = html(<TemplatesScreen />);
    assert.match(h, /Alterações valem para casos novos/);
    assert.match(h, /Não habilitados para este escritório/);
    assert.match(h, /Os tipos de caso do escritório são definidos pela plataforma na implantação\. Solicite a habilitação ao suporte\./);
    assert.match(h, /Não há classificação automática do tipo de caso por IA/);
    assert.doesNotMatch(h, />Habilitar</);
  });
  it('Política de IA: limites fixos e nenhuma promessa proibida', () => {
    const h = html(<AiPolicyScreen />);
    assert.match(h, /A IA propõe e cita a fonte; a pessoa confere, aprova e assume\./);
    assert.doesNotMatch(h, /zero retenção/i);
    assert.doesNotMatch(h, /aprovado pela OAB|chancelado pela OAB/i);
  });
  it('Indicadores: nota fixa e visão por pessoa desligada por padrão', () => {
    const h = html(<IndicatorsScreen />);
    assert.match(h, /mede etapas operacionais concluídas, não mérito nem chance de êxito/);
    assert.doesNotMatch(h, /Volume por advogado/);
    assert.doesNotMatch(h, /Responsável/);
  });
  it('Onboarding: lista os sete passos', () => {
    const h = html(<OnboardingScreen />);
    assert.match(h, /7 de 7 passos concluídos/);
    assert.match(h, /Caso piloto/);
  });
});
