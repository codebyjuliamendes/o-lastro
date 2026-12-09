import { Module } from '@nestjs/common';
import { SupportGrantsController } from './support-grants.controller';
import { SupportGrantsService } from './support-grants.service';

@Module({ controllers: [SupportGrantsController], providers: [SupportGrantsService] })
export class SupportModule {}
