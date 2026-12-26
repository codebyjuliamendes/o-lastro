import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuditModule } from './modules/audit/audit.module';
import { AuthzModule } from './modules/authz/authz.module';
import { PermissionsGuard } from './modules/authz/permissions.guard';
import { CostlyRouteGuard } from './modules/authz/costly-route.guard';
import { AuthGuard } from './modules/identity-tenancy/auth.guard';
import { IdentityTenancyModule } from './modules/identity-tenancy/identity-tenancy.module';
import { CasesModule } from './modules/cases/cases.module';
import { ClientsModule } from './modules/clients/clients.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { DeadlinesModule } from './modules/deadlines/deadlines.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { FeesModule } from './modules/fees/fees.module';
import { InsightsModule } from './modules/insights/insights.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { PartiesModule } from './modules/parties/parties.module';
import { DraftsModule } from './modules/drafts/drafts.module';
import { ExtractionModule } from './modules/extraction/extraction.module';
import { SupportModule } from './modules/support/support.module';
import { SummariesModule } from './modules/summaries/summaries.module';
import { OperationsModule } from './modules/operations/operations.module';
import { PortalCoreModule, PortalModule } from './modules/portal/portal.module';
import { RequestsModule } from './modules/requests/requests.module';
import { PrivacyModule } from './modules/privacy/privacy.module';
import { TemplatesModule } from './modules/templates/templates.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { CourtLookupModule } from './modules/court-lookup/court-lookup.module';
import { ReadinessModule } from './modules/readiness/readiness.module';

// Guards GLOBAIS na ordem: autenticação, depois autorização. Rota nova nasce protegida e negada por padrão (SEC-CI-004).
@Module({
  imports: [
    AuthzModule,
    JobsModule,
    IdentityTenancyModule,
    AuditModule,
    CasesModule,
    ClientsModule,
    PartiesModule,
    DeadlinesModule,
    DocumentsModule,
    FeesModule,
    InsightsModule,
    NotificationsModule,
    TasksModule,
    RequestsModule,
    ExtractionModule,
    DraftsModule,
    TemplatesModule,
    PrivacyModule,
    SummariesModule,
    SupportModule,
    OperationsModule,
    PortalCoreModule,
    PortalModule,
    CourtLookupModule,
    ReadinessModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: CostlyRouteGuard },
  ],
})
export class AppModule {}
