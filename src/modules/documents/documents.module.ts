import { Module } from '@nestjs/common';
import { DocumentsController } from './documents.controller';
import { CLIENT_UPLOADS } from './documents.port';
import { DocumentsService } from './documents.service';
import { DeterministicScanner, InMemoryObjectStorage } from './storage.double';
import { MALWARE_SCANNER, OBJECT_STORAGE } from './storage.port';

// Adaptadores reais de Storage/antivírus: pendentes (PEND-V-53, T1-021 VERIFICAR). Hoje doubles em memória, trocáveis por overrideProvider ou adaptador novo.
@Module({
  controllers: [DocumentsController],
  providers: [
    DocumentsService,
    { provide: CLIENT_UPLOADS, useExisting: DocumentsService },
    { provide: OBJECT_STORAGE, useClass: InMemoryObjectStorage },
    { provide: MALWARE_SCANNER, useFactory: (s: InMemoryObjectStorage) => new DeterministicScanner(s), inject: [OBJECT_STORAGE] },
  ],
  exports: [OBJECT_STORAGE, CLIENT_UPLOADS],
})
export class DocumentsModule {}
