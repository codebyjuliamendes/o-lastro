import { SliceStore, auditVia } from '../../domain/slice';
import { fail, ok, type Result } from '../../domain/rules';
import type { Role } from '../../domain/types';
import { validateBlocks, type ModelBlockLike } from './logic';

/**
 * Estado próprio da área "modelos" (chave 'lastro.mock.modelos.v1'). Modelos de peça SINTÉTICOS (nada é peça real).
 * Versões são imutáveis: salvar = nova versão; restaurar = nova versão copiada. Aprovar/exportar NÃO existe aqui (RI-1, RI-3).
 */

export type ModelBlock = ModelBlockLike;

export interface ModelVersion {
  no: number;
  at: string;
  byId: string;
  note: string;
  blocks: ModelBlock[];
}

export interface DocModel {
  id: string;
  name: string;
  /** Tipo de caso (WorkflowTemplate.id) a que o modelo serve. */
  templateId: string;
  /** Última = vigente. Nunca se altera uma versão existente. */
  versions: ModelVersion[];
}

export interface ModelosSlice {
  models: DocModel[];
  seq: number;
}

export const SEED_AT = '2026-12-01T09:00:00.000Z';
const SEED_BY = 'm_adv1';

const blk = (id: string, heading: string, body: string): ModelBlock => ({ id, heading, body });

export function seedModelos(): ModelosSlice {
  const v = (blocks: ModelBlock[]): ModelVersion[] => [{ no: 1, at: SEED_AT, byId: SEED_BY, note: 'Modelo inicial (sintético)', blocks }];
  return {
    seq: 3,
    models: [
      {
        id: 'mod_prev_req',
        name: 'Requerimento de aposentadoria por idade (esqueleto)',
        templateId: 'tpl_prev_idade',
        versions: v([
          blk('b1', 'Qualificação do segurado', '{{Nome}}, CPF {{CPF}}, nascido(a) em {{Data de nascimento}}, residente em {{Endereço}}.'),
          blk('b2', 'Vínculos e contribuições', 'NIT {{NIT}}. Tempo de contribuição apurado nos documentos de origem: {{Tempo de contribuição}}. Último empregador: {{Último empregador}}.'),
          blk('b3', 'Pedido', 'Requer a análise do benefício de aposentadoria por idade, com base nos dados acima. Texto de modelo sintético: o advogado redige e assume a peça.'),
        ]),
      },
      {
        id: 'mod_trab_ini',
        name: 'Reclamação trabalhista: fatos do contrato (esqueleto)',
        templateId: 'tpl_trab_rec',
        versions: v([
          blk('b1', 'Partes', 'Reclamante: {{Nome}}, CPF {{CPF}}. Reclamada: {{Empregador}}.'),
          blk('b2', 'Contrato de trabalho', 'Admissão em {{Data de admissão}} e desligamento em {{Data de demissão}}.'),
          blk('b3', 'Rescisão', 'Motivo registrado: {{Motivo da rescisão}}. Valor líquido do termo: {{Valor líquido}}. Texto de modelo sintético.'),
        ]),
      },
      {
        id: 'mod_fam_qual',
        name: 'Divórcio consensual: qualificação das partes (esqueleto)',
        templateId: 'tpl_fam_div',
        versions: v([blk('b1', 'Partes', '{{Nome}}, CPF {{CPF}}. Texto de modelo sintético.')]),
      },
    ],
  };
}

export const modelosStore = new SliceStore<ModelosSlice>('lastro.mock.modelos.v1', seedModelos);

// ---------- regras puras: (slice, input) => { slice, result } ----------

export interface Out<T> {
  slice: ModelosSlice;
  result: Result<T>;
}
const same = <T>(slice: ModelosSlice, result: Result<T>): Out<T> => ({ slice, result });

interface Actor {
  byId: string;
  role: Role;
  at: string;
}

/** Só pessoa com papel de advogado(a) ou administração edita modelos. IA nunca (RI-1); apoio e operação só leem. */
function guard(a: Actor): Result<never> | undefined {
  if (a.byId === 'ai') return fail('ai_actor', 'A IA não edita modelos.');
  if (a.role !== 'adv' && a.role !== 'adm') return fail('forbidden', 'Seu perfil lê os modelos, mas não os edita.');
  return undefined;
}

export const currentVersion = (m: DocModel): ModelVersion => m.versions[m.versions.length - 1]!;
export const getModel = (s: ModelosSlice, id: string): DocModel | undefined => s.models.find((m) => m.id === id);

const sameBlocks = (a: ModelBlock[], b: ModelBlock[]): boolean => JSON.stringify(a.map((x) => [x.id, x.heading, x.body])) === JSON.stringify(b.map((x) => [x.id, x.heading, x.body]));

export function createModel(s: ModelosSlice, input: Actor & { name: string; templateId: string; knownTemplateIds: string[] }): Out<DocModel> {
  const g = guard(input);
  if (g) return same(s, g);
  if (input.name.trim() === '') return same(s, fail('invalid', 'Informe o nome do modelo.'));
  if (!input.knownTemplateIds.includes(input.templateId)) return same(s, fail('invalid', 'Tipo de caso desconhecido.'));
  const id = `mod_${s.seq + 1}`;
  const model: DocModel = {
    id,
    name: input.name.trim(),
    templateId: input.templateId,
    versions: [{ no: 1, at: input.at, byId: input.byId, note: 'Modelo criado', blocks: [{ id: `${id}_b1`, heading: 'Seção 1', body: '' }] }],
  };
  return same({ models: [...s.models, model], seq: s.seq + 1 }, ok(model));
}

export function saveVersion(s: ModelosSlice, input: Actor & { modelId: string; blocks: ModelBlock[]; note: string; known: readonly string[] }): Out<ModelVersion> {
  const g = guard(input);
  if (g) return same(s, g);
  const m = getModel(s, input.modelId);
  if (!m) return same(s, fail('not_found', 'Modelo não encontrado.'));
  if (input.blocks.length === 0) return same(s, fail('invalid', 'O modelo precisa de ao menos uma seção.'));
  const issues = validateBlocks(input.blocks, input.known);
  if (issues.length > 0) return same(s, fail('invalid', `Corrija antes de salvar: ${issues.map((i) => i.message).join(' ')}`));
  if (sameBlocks(currentVersion(m).blocks, input.blocks)) return same(s, fail('conflict', 'Nada mudou desde a versão vigente.'));
  const version: ModelVersion = { no: currentVersion(m).no + 1, at: input.at, byId: input.byId, note: input.note.trim() || 'Edição', blocks: input.blocks.map((b) => ({ ...b })) };
  return same({ ...s, models: s.models.map((x) => (x.id === m.id ? { ...x, versions: [...x.versions, version] } : x)) }, ok(version));
}

export function restoreVersion(s: ModelosSlice, input: Actor & { modelId: string; versionNo: number }): Out<ModelVersion> {
  const g = guard(input);
  if (g) return same(s, g);
  const m = getModel(s, input.modelId);
  const old = m?.versions.find((v) => v.no === input.versionNo);
  if (!m || !old) return same(s, fail('not_found', 'Versão não encontrada.'));
  if (sameBlocks(currentVersion(m).blocks, old.blocks)) return same(s, fail('conflict', 'Esta versão já é a vigente.'));
  const version: ModelVersion = { no: currentVersion(m).no + 1, at: input.at, byId: input.byId, note: `Restaurada da v${old.no}`, blocks: old.blocks.map((b) => ({ ...b })) };
  return same({ ...s, models: s.models.map((x) => (x.id === m.id ? { ...x, versions: [...x.versions, version] } : x)) }, ok(version));
}

/** Grava o resultado no store só se deu certo e registra na trilha encadeada do AppState (RI-5). */
export function commitModelos<T>(out: Out<T>, audit?: (value: T) => { action: string; objectId: string; summary: string }): Result<T> {
  if (out.result.ok) {
    modelosStore.set(out.slice);
    if (audit) auditVia({ objectType: 'model', ...audit(out.result.value) });
  }
  return out.result;
}
