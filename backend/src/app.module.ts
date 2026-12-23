import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HealthController } from './health/health.controller';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { CompaniesModule } from './companies/companies.module';
import { DepartmentsModule } from './departments/departments.module';
import { CostCentersModule } from './cost-centers/cost-centers.module';
import { WorkingDayProfilesModule } from './working-day-profiles/working-day-profiles.module';
import { SuppliersModule } from './suppliers/suppliers.module';
import { ImportExamplesModule } from './import-examples/import-examples.module';
import { AccountsModule } from './accounts/accounts.module';
import { AuditModule } from './audit/audit.module';
import { RecordHistoryModule } from './audit/record-history.module';
import { SettingsHistoryModule } from './audit/settings-history/settings-history.module';
import { SpendModule } from './spend/spend.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { RolesModule } from './roles/roles.module';
import { ContractsModule } from './contracts/contracts.module';
import { PermissionsModule } from './permissions/permissions.module';
import { BillingModule } from './billing/billing.module';
import { TenantsModule } from './tenants/tenants.module';
import { TenantBaselineModule } from './tenants/tenant-baseline.module';
import { PublicController } from './public/public.controller';
import { EmailModule } from './email/email.module';
import { TrialSignup } from './public/trial-signup.entity';
import { AdminTenantsModule } from './admin/tenants/admin-tenants.module';
import { AdminTrialsModule } from './admin/trials/admin-trials.module';
import { DemoDataModule } from './demo-data/demo-data.module';
import { FreezeModule } from './freeze/freeze.module';
import { BudgetColumnsModule } from './budget-columns/budget-columns.module';
import { MasterDataOperationsModule } from './master-data/master-data-operations.module';
import { CurrencyModule } from './currency/currency.module';
import { ContactsModule } from './contacts/contacts.module';
import { AdminCoaTemplatesModule } from './admin/coa-templates/admin-coa-templates.module';
import { AdminOpsModule } from './admin/ops/admin-ops.module';
import { AdminBrandingModule } from './admin/branding/admin-branding.module';
import { StorageModule } from './common/storage/storage.module';
import { DocumentExportModule } from './common/document-export.module';
import { ApplicationsModule } from './applications/applications.module';
import { AppInstancesModule } from './app-instances/app-instances.module';
import { AssetsModule } from './assets/assets.module';
import { TechnologiesModule } from './technologies/technologies.module';
import { VulnerabilitiesModule } from './vulnerabilities/vulnerabilities.module';
import { AdministrationViewModule } from './technologies/reports/administration-view.module';
import { IncidentsModule } from './incidents/incidents.module';
import { AppAssetAssignmentsModule } from './app-asset-assignments/app-asset-assignments.module';
import { InterfacesModule } from './interfaces/interfaces.module';
import { InterfaceBindingsModule } from './interface-bindings/interface-bindings.module';
import { InterfaceChangesModule } from './interface-changes/interface-changes.module';
import { InterfaceSharedLegsModule } from './interface-shared-legs/interface-shared-legs.module';
import { InterfaceFilesModule } from './interface-files/interface-files.module';
import { InterfaceConnectionLinksModule } from './interface-connection-links/interface-connection-links.module';
import { InterfaceEditorModule } from './interfaces/interface-editor.module';
import { ItOpsSettingsModule } from './it-ops-settings/it-ops-settings.module';
import { BusinessProcessesModule } from './business-processes/business-processes.module';
import { LocationsModule } from './locations/locations.module';
import { ConnectionsModule } from './connections/connections.module';
import { PortfolioModule } from './portfolio/portfolio.module';
import { TasksModule } from './tasks/tasks.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { OnboardingModule } from './onboarding/onboarding.module';
import { DiscoveryCallModule } from './discovery-call/discovery-call.module';
import { TrialMailsModule } from './email/trial-mails/trial-mails.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ThrottlerModule } from '@nestjs/throttler';
import { RateLimitGuard } from './common/rate-limit.guard';
import { TurnstileService } from './public/turnstile.service';
import { ConfigController } from './config/config.controller';
import { KnowledgeModule } from './knowledge/knowledge.module';
import { AiModule } from './ai/ai.module';
import { PlatformAiModule } from './ai/platform/platform-ai.module';
import { ScheduledTasksModule } from './admin/scheduled-tasks/scheduled-tasks.module';
import { InstallationModule } from './installation/installation.module';
import { DataAccessModule } from './data-access/data-access.module';
import { CleanupModule } from './cleanup/cleanup.module';
import { NetboxModule } from './netbox/netbox.module';
import { ListContextsModule } from './common/list-context/list-contexts.module';
import { apiProcessCount, clusterWorkerId } from './common/cluster/process-role';
import { DatabaseThrottlerStorage } from './common/rate-limit-store';
import { DataSource, DataSourceOptions } from 'typeorm';
import { isConnectionError } from './common/database-connection-error';
import { runStartupMigrations, warnPendingMigrations } from './common/startup-migrations';
import { migrationsSkipped } from './common/skip-migrations';
import { readPoolMax } from './common/db-pool-budget';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Rate limit counts: in this process's memory with one API process, as before; in the
    // database with several (API_WORKERS > 1), so the limits hold for all of them together.
    ThrottlerModule.forRootAsync({
      inject: [DataSource],
      useFactory: (dataSource: DataSource) => ({
        throttlers: [{ ttl: 60_000, limit: 10 }],
        storage: apiProcessCount() > 1 ? new DatabaseThrottlerStorage(dataSource) : undefined,
      }),
    }),
    ScheduleModule.forRoot(),
    TypeOrmModule.forRootAsync({
      useFactory: () => {
        const url = process.env.DATABASE_URL;
        return {
          type: 'postgres',
          url,
          autoLoadEntities: true,
          synchronize: false,
          ssl: false,
          // A cluster worker never runs the migrations: the primary ran them once before forking
          // (scripts/migrate-and-start.js). SKIP_MIGRATIONS leaves them to a separate step (a
          // migration Job, `npm run migrate`; common/skip-migrations.ts).
          migrationsRun: clusterWorkerId() === null && !migrationsSkipped(),
          migrations: [__dirname + '/migrations/*.{ts,js}'],
          logging: ['error', 'warn'],
          applicationName: process.env.DB_APP_NAME || 'cio-api',
          // Nest retries this factory nine times, 3 s apart. Only a lost connection is retried
          // (common/database-connection-error.ts, the same test as scripts/migrate-and-start.js).
          // A refused role or a failed migration stops the start at once.
          toRetry: isConnectionError,
          extra: {
            // Per API process: with API_WORKERS > 1 the API opens up to workers × DB_POOL_MAX
            // connections (checked at start against max_connections, db-pool-budget.ts).
            max: readPoolMax(),
            min: parseInt(process.env.DB_POOL_MIN || '2', 10),
            idleTimeoutMillis: parseInt(process.env.DB_POOL_IDLE_TIMEOUT || '30000', 10),
            connectionTimeoutMillis: parseInt(process.env.DB_POOL_CONNECTION_TIMEOUT || '10000', 10),
            application_name: process.env.DB_APP_NAME || 'cio-api',
          },
        } as any;
      },
      // The migrations run here rather than inside DataSource.initialize(): the role is checked
      // and the data-access guard runs first (common/startup-migrations.ts).
      dataSourceFactory: async (options) => {
        const runMigrations = Boolean(options?.migrationsRun);
        const dataSource = new DataSource({ ...options, migrationsRun: false } as DataSourceOptions);
        await dataSource.initialize();
        if (!runMigrations) {
          // Every process: an empty database stops each one; the lead process writes the line.
          if (migrationsSkipped()) await warnPendingMigrations(dataSource);
          return dataSource;
        }
        try {
          await runStartupMigrations(dataSource);
        } catch (error) {
          await dataSource.destroy().catch(() => undefined);
          throw error;
        }
        return dataSource;
      },
    }),
    UsersModule,
    AuthModule,
    EmailModule,
    AuditModule,
    RecordHistoryModule,
    SettingsHistoryModule,
    CompaniesModule,
    DepartmentsModule,
    CostCentersModule,
    WorkingDayProfilesModule,
    SuppliersModule,
    ImportExamplesModule,
    AccountsModule,
    SpendModule,
    AnalyticsModule,
    RolesModule,
    ContractsModule,
    PermissionsModule,
    BillingModule,
    TenantsModule,
    TenantBaselineModule,
    AdminTenantsModule,
    AdminTrialsModule,
    DemoDataModule,
    AdminCoaTemplatesModule,
    AdminOpsModule,
    AdminBrandingModule,
    FreezeModule,
    BudgetColumnsModule,
    CurrencyModule,
    ContactsModule,
    MasterDataOperationsModule,
    TypeOrmModule.forFeature([TrialSignup]),
    StorageModule,
    ApplicationsModule,
    AppInstancesModule,
    AssetsModule,
    TechnologiesModule,
    VulnerabilitiesModule,
    AdministrationViewModule,
    IncidentsModule,
    AppAssetAssignmentsModule,
    InterfacesModule,
    InterfaceBindingsModule,
    InterfaceChangesModule,
    InterfaceSharedLegsModule,
    InterfaceFilesModule,
    InterfaceConnectionLinksModule,
    InterfaceEditorModule,
    ConnectionsModule,
    ItOpsSettingsModule,
    BusinessProcessesModule,
    LocationsModule,
    PortfolioModule,
    TasksModule,
    DashboardModule,
    OnboardingModule,
    DiscoveryCallModule,
    TrialMailsModule,
    NotificationsModule,
    KnowledgeModule,
    DocumentExportModule,
    PlatformAiModule,
    AiModule,
    ScheduledTasksModule,
    InstallationModule,
    CleanupModule,
    NetboxModule,
    ListContextsModule,
    DataAccessModule,
  ],
  controllers: [HealthController, PublicController, ConfigController],
  providers: [RateLimitGuard, TurnstileService],
})
export class AppModule {}
