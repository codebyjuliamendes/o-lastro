import { Module } from '@nestjs/common';
import { CasesModule } from '../cases/cases.module';
import { ClientsController } from './clients.controller';
import { ContactsService } from './contacts.service';
import { ClientsService } from './clients.service';

// O cofre (DOCUMENT_VAULT) é fornecido pelo bootstrap (main.ts / testes): chaves vêm do ambiente, nunca do código.
@Module({ imports: [CasesModule], controllers: [ClientsController], providers: [ClientsService, ContactsService] })
export class ClientsModule {}
