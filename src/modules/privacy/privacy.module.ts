import { Module } from '@nestjs/common';
import { PrivacyController } from './privacy.controller';
import { PrivacyService } from './privacy.service';

// O cofre (DOCUMENT_VAULT) vem do bootstrap (como em clients). Worker/IA não têm acesso (RI-1): sem GRANT no banco.
@Module({ controllers: [PrivacyController], providers: [PrivacyService] })
export class PrivacyModule {}
