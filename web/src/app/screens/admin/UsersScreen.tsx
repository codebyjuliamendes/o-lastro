import { useState, type FormEvent } from 'react';
import { Button, StatusBadge } from '../../../components';
import { inviteMember, updateMember } from '../../domain/rules';
import { useApp } from '../../domain/store';
import type { Member, Role } from '../../domain/types';
import { Card, ConfirmFooter, Dialog, Field, Notice, PageHeader } from '../../../components';
import { FeedbackNotice, useFeedback } from './feedback';

export const ROLE_NAME: Record<Role, string> = { adm: 'Administrador', adv: 'Advogado', apo: 'Apoio', ops: 'Plataforma' };
const EDITABLE_ROLES: Exclude<Role, 'ops'>[] = ['adm', 'adv', 'apo'];

/** Matriz de permissões em texto curto (REQ-UX-018: "aprovado", "conferido" e "validado" não se confundem). */
const MATRIX: { who: string; can: string }[] = [
  { who: 'Administrador', can: 'Gerencia pessoas, permissões, checklists, política de IA e auditoria. Só aprova minuta se também tiver a permissão de aprovar.' },
  { who: 'Advogado', can: 'Trabalha os casos, confere dados e valida documentos. Aprova minuta e confirma prazo processual quando tem a permissão de aprovar.' },
  { who: 'Apoio', can: 'Trabalha os casos. Valida documentos só se o administrador liberar (padrão: não). Nunca aprova minuta.' },
  { who: 'Plataforma', can: 'Define os tipos de caso do escritório na implantação. Não aparece na equipe do escritório.' },
];

export function UsersScreen() {
  const { state, me, act } = useApp();
  const { feedback, report, clear } = useFeedback();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Exclude<Role, 'ops'>>('adv');
  const [toDeactivate, setToDeactivate] = useState<Member | null>(null);
  const [inviting, setInviting] = useState(false);

  const patch = (m: Member, p: Partial<Pick<Member, 'role' | 'canApprove' | 'canValidateDocs' | 'active'>>, okText: string) =>
    report(act((s, c) => updateMember(s, { memberId: m.id, patch: p, byId: c.byId, at: c.at })), okText);

  const invite = (e: FormEvent) => {
    e.preventDefault();
    const sent = report(act((s, c) => inviteMember(s, { name, email, role, byId: c.byId, at: c.at })), `Convite enviado a ${name.trim()}. A pessoa começa sem permissão de aprovar.`);
    if (sent) {
      setName('');
      setEmail('');
      setInviting(false);
    }
  };

  const confirmDeactivate = () => {
    if (!toDeactivate) return;
    patch(toDeactivate, { active: false }, `${toDeactivate.name} foi desativado(a). O histórico fica na trilha.`);
    setToDeactivate(null);
  };

  const hasRoleChangeRisk = (m: Member) => m.id === me.id;

  return (
    <>
      <PageHeader
        title="Usuários e permissões"
        subtitle="Quem acessa o escritório e o que cada pessoa pode fazer. Toda alteração entra na trilha de auditoria."
        actions={
          <Button
            onClick={() => {
              clear();
              setInviting(true);
            }}
          >Convidar pessoa
          </Button>
        }
      />
      {!inviting && <FeedbackNotice feedback={feedback} />}

      <Card title="Pessoas do escritório">
        <div className="adm-tablewrap">
          <table className="app-table">
            <caption className="app-sub">Alterar uma opção grava na hora e registra na auditoria.</caption>
            <thead>
              <tr>
                <th scope="col">Pessoa</th>
                <th scope="col">Papel</th>
                <th scope="col">Pode aprovar minuta e validar documentos</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {state.members.map((m) => {
                const platform = m.role === 'ops';
                const apoio = m.role === 'apo';
                return (
                  <tr key={m.id}>
                    <th scope="row">
                      {m.name}
                      {m.id === me.id && <span className="app-muted"> (você)</span>}
                      <div className="app-hint">{m.email}</div>
                    </th>
                    <td>
                      {platform ? (
                        ROLE_NAME.ops
                      ) : (
                        <select
                          className="app-select"
                          aria-label={`Papel de ${m.name}`}
                          value={m.role}
                          onChange={(e) => patch(m, { role: e.target.value as Role }, `Papel de ${m.name} alterado para ${ROLE_NAME[e.target.value as Role]}.`)}
                        >
                          {EDITABLE_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_NAME[r]}
                            </option>
                          ))}
                        </select>
                      )}
                      {hasRoleChangeRisk(m) && !platform && <div className="app-hint">Cuidado ao mudar o seu próprio papel.</div>}
                    </td>
                    <td>
                      <div className="adm-checks">
                        <label className={`adm-check${platform || apoio ? ' adm-check--off' : ''}`}>
                          <input
                            type="checkbox"
                            checked={m.canApprove}
                            disabled={platform || apoio}
                            aria-describedby={apoio ? `apoio-${m.id}` : undefined}
                            onChange={(e) => patch(m, { canApprove: e.target.checked }, `${m.name}: aprovar minuta ${e.target.checked ? 'liberado' : 'retirado'}.`)}
                          />
                          <span>Pode aprovar minuta</span>
                        </label>
                        <label className={`adm-check${platform ? ' adm-check--off' : ''}`}>
                          <input
                            type="checkbox"
                            checked={m.canValidateDocs}
                            disabled={platform}
                            onChange={(e) => patch(m, { canValidateDocs: e.target.checked }, `${m.name}: validar documentos ${e.target.checked ? 'liberado' : 'retirado'}.`)}
                          />
                          <span>Pode validar documentos</span>
                        </label>
                      </div>
                      {apoio && (
                        <div id={`apoio-${m.id}`} className="app-hint">
                          Apoio nunca aprova minuta. Validar documentos é configurável; o padrão é não.
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="adm-cell-stack">
                        <StatusBadge tone={m.active ? 'success' : 'neutral'}>{m.active ? 'Ativo' : 'Inativo'}</StatusBadge>
                        {!platform &&
                          (m.active ? (
                            <Button variant="secondary" onClick={() => setToDeactivate(m)}>
                              Desativar
                            </Button>
                          ) : (
                            <Button variant="secondary" onClick={() => patch(m, { active: true }, `${m.name} foi reativado(a).`)}>
                              Reativar
                            </Button>
                          ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <details className="adm-more">
        <summary>Como as permissões funcionam</summary>
        <div className="adm-more__body">
          <ul className="adm-list">
            {MATRIX.map((r) => (
              <li key={r.who}>
                <strong>{r.who}.</strong> {r.can}
              </li>
            ))}
          </ul>
          <Notice tone="info">A IA não tem papel no escritório: ela propõe e cita a fonte; a pessoa confere, aprova e assume. Ninguém desativa o próprio acesso.</Notice>
        </div>
      </details>

      <Dialog
        open={inviting}
        title="Convidar pessoa"
        onClose={() => setInviting(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setInviting(false)}>
              Cancelar
            </Button>
            <Button type="submit" form="adm-invite-form">
              Enviar convite
            </Button>
          </>
        }
      >
        <form id="adm-invite-form" className="app-stack" onSubmit={invite} noValidate>
          <FeedbackNotice feedback={feedback} />
          <Field label="Nome">{(id) => <input id={id} className="app-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />}</Field>
          <Field label="E-mail" hint="O convite é enviado a este endereço.">
            {(id) => <input id={id} className="app-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />}
          </Field>
          <Field label="Papel">
            {(id) => (
              <select id={id} className="app-select" value={role} onChange={(e) => setRole(e.target.value as Exclude<Role, 'ops'>)}>
                {EDITABLE_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_NAME[r]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <p className="app-hint">A pessoa convidada entra sem permissão de aprovar minuta. Quem libera essa permissão é você, depois do convite.</p>
        </form>
      </Dialog>

      <Dialog
        open={toDeactivate !== null}
        title="Desativar acesso"
        onClose={() => setToDeactivate(null)}
        footer={<ConfirmFooter onCancel={() => setToDeactivate(null)} onConfirm={confirmDeactivate} confirmLabel="Desativar acesso" />}
      >
        <p>{toDeactivate?.name} perde o acesso ao escritório. O que a pessoa já fez continua registrado na trilha de auditoria. Você pode reativar depois.</p>
      </Dialog>
    </>
  );
}
