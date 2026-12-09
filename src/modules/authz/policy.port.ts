import { RequestContext } from '../../shared/request-context';
// Porta do MOD-02. Autorização decidida no servidor pelo banco (app.has_permission); IA nunca recebe permissão sensível (RI-1).
export interface PolicyService {
  can(ctx: RequestContext, permission: string): Promise<boolean>;
}
export const POLICY = Symbol('POLICY');
