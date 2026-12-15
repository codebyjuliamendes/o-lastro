import type { RouteDef } from '../router';
import { routes as dashboard } from './dashboard.routes';
import { routes as casos } from './casos.routes';
import { routes as documentos } from './documentos.routes';
import { routes as dossie } from './dossie.routes';
import { routes as admin } from './admin.routes';
import { routes as ops } from './ops.routes';
import { routes as portal } from './portal.routes';

/** Ordem importa: rotas mais específicas antes das genéricas (primeira que casa vence). */
export const ROUTES: RouteDef[] = [...dashboard, ...casos, ...documentos, ...dossie, ...admin, ...ops, ...portal];
