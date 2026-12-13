import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { GlobalHttpExceptionFilter } from './common/filters/http-exception.filter';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response-envelope.interceptor';
import { TenantContextMiddleware } from './common/middleware/tenant-context.middleware';
import { AdministrationModule } from './modules/administration/administration.module';
import { AdmissionsModule } from './modules/admissions/admissions.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { CertificatesModule } from './modules/certificates/certificates.module';
import { CommunicationModule } from './modules/communication/communication.module';
import { DashboardsModule } from './modules/dashboards/dashboards.module';
import { EventsModule } from './modules/events/events.module';
import { FinanceModule } from './modules/finance/finance.module';
import { FrontOfficeModule } from './modules/front-office/front-office.module';
import { HrModule } from './modules/hr/hr.module';
import { LeaveModule } from './modules/leave/leave.module';
import { Level2AcademicsModule } from './modules/level2-academics/level2-academics.module';
import { Level2CampusOpsModule } from './modules/level2-campus-ops/level2-campus-ops.module';
import { Level2FinanceAttendanceModule } from './modules/level2-finance-attendance/level2-finance-attendance.module';
import { Level2LifecycleModule } from './modules/level2-lifecycle/level2-lifecycle.module';
import { Level3IntelligenceModule } from './modules/level3-intelligence/level3-intelligence.module';
import { LibraryModule } from './modules/library/library.module';
import { MaintenanceModule } from './modules/maintenance/maintenance.module';
import { ProcurementInventoryModule } from './modules/procurement-inventory/procurement-inventory.module';
import { StudentsModule } from './modules/students/students.module';
import { AiBridgeModule } from './platform/ai-bridge/ai-bridge.module';
import { AuditModule } from './platform/audit/audit.module';
import { AuthModule } from './platform/auth/auth.module';
import { JwtAuthGuard } from './platform/auth/jwt-auth.guard';
import { DocumentGeneratorModule } from './platform/documents/document-generator.module';
import { HealthController } from './platform/health/health.controller';
import { IntegrationsModule } from './platform/integrations/integrations.module';
import { JobsModule } from './platform/jobs/jobs.module';
import { NotificationModule } from './platform/notifications/notification.module';
import { NotificationsController } from './platform/notifications/notifications.controller';
import { PrismaModule } from './platform/prisma/prisma.module';
import { RbacGuard } from './platform/rbac/rbac.guard';
import { RbacModule } from './platform/rbac/rbac.module';
import { StorageModule } from './platform/storage/storage.module';
import { TenancyModule } from './platform/tenancy/tenancy.module';
import { WorkflowsModule } from './platform/workflows/workflows.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['../.env', '.env'],
    }),
    ScheduleModule.forRoot(),
    PrismaModule,
    AuditModule,
    AiBridgeModule,
    StorageModule,
    DocumentGeneratorModule,
    NotificationModule,
    RbacModule,
    AuthModule,
    TenancyModule,
    WorkflowsModule,
    IntegrationsModule,
    DashboardsModule,
    AdmissionsModule,
    StudentsModule,
    AttendanceModule,
    FinanceModule,
    CertificatesModule,
    CommunicationModule,
    LeaveModule,
    AdministrationModule,
    LibraryModule,
    FrontOfficeModule,
    HrModule,
    ProcurementInventoryModule,
    MaintenanceModule,
    EventsModule,
    Level2LifecycleModule,
    Level2FinanceAttendanceModule,
    Level2AcademicsModule,
    Level2CampusOpsModule,
    Level3IntelligenceModule,
    JobsModule,
  ],
  controllers: [HealthController, NotificationsController],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RbacGuard },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    { provide: APP_FILTER, useClass: GlobalHttpExceptionFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TenantContextMiddleware).forRoutes('*');
  }
}
