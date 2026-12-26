import { Module } from '@nestjs/common';
import { ReadinessController } from './readiness.controller';
import { READINESS_PORT } from './readiness.port';
import { ReadinessService } from './readiness.service';

// MOD-21 readiness (RI-6, ADR-019): só LEITURA na API. A escrita do índice é do banco (gatilhos + papel readiness_writer, migração 0067).
@Module({
  controllers: [ReadinessController],
  providers: [ReadinessService, { provide: READINESS_PORT, useExisting: ReadinessService }],
  exports: [READINESS_PORT],
})
export class ReadinessModule {}
