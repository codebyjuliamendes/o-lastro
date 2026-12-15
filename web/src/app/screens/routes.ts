import type { RouteDef } from '../router';
import { routes as dashboard } from './dashboard.routes';
import { routes as casos } from './casos.routes';
import { routes as documentos } from './documentos.routes';
import { routes as dossie } from './dossie.routes';
import { routes as admin } from './admin.routes';
import { routes as ops } from './ops.routes';
import { routes as portal } from './portal.routes';
import { routes as comunicacao } from './comunicacao.routes';
import { routes as modelos } from './modelos.routes';
import { routes as revisor } from './revisor.routes';
import { routes as financeiro } from './financeiro.routes';
import { routes as privacidade } from './privacidade.routes';
import { routes as cliente } from './cliente.routes';
import { routes as mobile } from './mobile.routes';

/** Ordem importa: rotas mais específicas antes das genéricas (primeira que casa vence). */
export const ROUTES: RouteDef[] = [...dashboard, ...casos, ...documentos, ...dossie, ...admin, ...ops, ...portal, ...comunicacao, ...modelos, ...revisor, ...financeiro, ...privacidade, ...cliente, ...mobile];
