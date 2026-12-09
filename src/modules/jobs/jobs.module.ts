import { Global, Module } from '@nestjs/common';
import { JOB_PUBLISHER } from './job.port';
import { OutboxPublisher } from './outbox.publisher';

@Global()
@Module({ providers: [{ provide: JOB_PUBLISHER, useClass: OutboxPublisher }], exports: [JOB_PUBLISHER] })
export class JobsModule {}
