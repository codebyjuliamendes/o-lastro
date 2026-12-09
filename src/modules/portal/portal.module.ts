import { Global, Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module';
import { PortalController } from './portal.controller';
import { PortalSessionService } from './portal-session.service';
import { PORTAL_LINKS, PORTAL_SESSIONS } from './portal-session.port';
import { PortalTokens } from './portal-tokens';
import { PortalService } from './portal.service';

// Núcleo (tokens + sessão) global: o AuthGuard global resolve a sessão do portal e o worker recalcula o token do link pelas portas.
@Global()
@Module({
  providers: [
    { provide: PortalTokens, useFactory: () => new PortalTokens() },
    { provide: PORTAL_LINKS, useExisting: PortalTokens },
    PortalSessionService,
    { provide: PORTAL_SESSIONS, useExisting: PortalSessionService },
  ],
  exports: [PORTAL_LINKS, PORTAL_SESSIONS],
})
export class PortalCoreModule {}

@Module({ imports: [DocumentsModule], controllers: [PortalController], providers: [PortalService] })
export class PortalModule {}
