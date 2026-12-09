import { DynamicModule, Global, Module } from '@nestjs/common';
import { Pool } from 'pg';
import { Database } from './database';
import { DB, VERIFIER_DB } from './request-context';

@Global()
@Module({})
export class DatabaseModule {
  static forPool(pool: Pool, verifierPool?: Pool): DynamicModule {
    return {
      module: DatabaseModule,
      providers: [
        { provide: DB, useValue: new Database(pool) },
        { provide: VERIFIER_DB, useValue: verifierPool ? new Database(verifierPool) : null },
      ],
      exports: [DB, VERIFIER_DB],
    };
  }
}
