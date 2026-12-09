import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../shared/database';
import { DB, RequestContext } from '../../shared/request-context';
import { PolicyService } from './policy.port';

@Injectable()
export class DbPolicyService implements PolicyService {
  constructor(@Inject(DB) private readonly db: Database) {}
  async can(ctx: RequestContext, permission: string): Promise<boolean> {
    // RI-1/ARQ-CI-011: só pessoa autenticada da equipe exerce permissão pela API; IA, integração, sistema e cliente nunca, independente da matriz.
    if (ctx.kind !== 'staff' || ctx.type !== 'user' || !ctx.role) return false;
    return this.db.inContext(ctx, async (tx) => (await tx.query<{ ok: boolean }>('select app.has_permission($1) as ok', [permission])).rows[0]?.ok === true);
  }
}
