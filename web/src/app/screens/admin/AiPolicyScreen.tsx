import { useState } from 'react';
import { Button } from '../../../components';
import { updateTenant } from '../../domain/rules';
import { useApp } from '../../domain/store';
import { Card, ConfirmFooter, Dialog, Notice, PageHeader } from '../../../components';
import { FeedbackNotice, useFeedback } from './feedback';

/** MSG-022 (doc 09 §15.2). Texto jurídico: sujeito a revisão jurídica antes de uso real (VER-030). */
export const AI_TERM_TEXT =
  'O escritório usa ferramentas de inteligência artificial para organizar e ler documentos. Todo resultado é conferido por advogado(a). A IA não toma decisões nem assina por você ou pelo escritório.';

export const AI_LIMITS: string[] = [
  'A IA propõe e cita a fonte; a pessoa confere, aprova e assume.',
  'A IA nunca aprova, assina nem protocola.',
  'Todo dado extraído cita documento e página. Sem página, não vira fato.',
  'Prazo processual é sempre confirmado por pessoa.',
  'Só a última versão aprovada da minuta pode ser exportada.',
];

export function AiPolicyScreen() {
  const { state, act } = useApp();
  const { feedback, report } = useFeedback();
  const [confirmOff, setConfirmOff] = useState(false);
  const policy = state.tenant.aiPolicy;

  const save = (aiPolicy: typeof policy, okText: string) => report(act((s, c) => updateTenant(s, { patch: { aiPolicy }, byId: c.byId, at: c.at })), okText);

  return (
    <>
      <PageHeader
        title="Política de IA, termos e consentimentos"
        subtitle="Como o escritório usa IA e o que o cliente vê antes de aceitar."
        actions={
          policy.aiEnabled ? (
            <Button variant="secondary" onClick={() => setConfirmOff(true)}>
              Desligar IA
            </Button>
          ) : (
            <Button onClick={() => save({ ...policy, aiEnabled: true }, 'IA ligada para o escritório. A mudança foi registrada na auditoria.')}>Ligar IA</Button>
          )
        }
      />
      <FeedbackNotice feedback={feedback} />

      <Card title="Política do escritório">
        <div className="app-row">
          <span className={`adm-tag ${policy.aiEnabled ? 'adm-tag--on' : 'adm-tag--off'}`}>{policy.aiEnabled ? 'IA ligada no escritório' : 'IA desligada no escritório'}</span>
        </div>
        <label className="adm-check">
          <input
            type="checkbox"
            checked={policy.clientNoticeRequired}
            onChange={(e) => save({ ...policy, clientNoticeRequired: e.target.checked }, e.target.checked ? 'O cliente passa a ver o termo de ciência de IA antes de usar o portal.' : 'O termo de ciência de IA deixou de ser exigido do cliente.')}
          />
          <span>Exigir a ciência do cliente sobre o uso de IA</span>
        </label>
        <p className="app-hint adm-tight">Nesta demonstração, a chave registra a política e a trilha; o efeito sobre o processamento é do servidor.</p>
      </Card>

      <Card title="Limites da IA" tone="ai">
        <ul className="adm-list">
          {AI_LIMITS.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <p className="app-hint adm-tight">Fixos: valem para todos os escritórios e não são configuráveis.</p>
      </Card>

      <details className="adm-more">
        <summary>Prévia do termo de ciência mostrado ao cliente</summary>
        <div className="adm-more__body">
          {policy.clientNoticeRequired ? (
            <>
              <blockquote className="adm-quote">{AI_TERM_TEXT}</blockquote>
              <p className="app-hint adm-tight">O cliente aceita ou recusa por item e pode ler o texto por inteiro. O aceite fica registrado e arquivado. Texto-modelo sujeito a revisão jurídica do escritório.</p>
            </>
          ) : (
            <Notice tone="warning">A ciência de IA não está sendo exigida do cliente. Ative a opção acima para exibir o termo.</Notice>
          )}
        </div>
      </details>

      <Dialog
        open={confirmOff}
        title="Desligar IA no escritório"
        onClose={() => setConfirmOff(false)}
        footer={
          <ConfirmFooter
            onCancel={() => setConfirmOff(false)}
            onConfirm={() => {
              save({ ...policy, aiEnabled: false }, 'IA desligada para o escritório. A mudança foi registrada na auditoria.');
              setConfirmOff(false);
            }}
            confirmLabel="Desligar IA"
          />
        }
      >
        <p>A política do escritório passa a indicar que a IA não deve ser usada. A mudança fica registrada na auditoria e pode ser desfeita.</p>
      </Dialog>
    </>
  );
}
