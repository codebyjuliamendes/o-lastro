import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module';
import { TemplatesController } from './templates.controller';
import { TEMPLATE_CATALOG } from './templates.port';
import { TemplatesService } from './templates.service';

@Module({
  imports: [DocumentsModule],
  controllers: [TemplatesController],
  providers: [TemplatesService, { provide: TEMPLATE_CATALOG, useExisting: TemplatesService }],
  exports: [TEMPLATE_CATALOG],
})
export class TemplatesModule {}
