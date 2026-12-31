import { Module, forwardRef } from '@nestjs/common';
import { ScheduledTasksModule } from '../admin/scheduled-tasks/scheduled-tasks.module';
import { AppAssetAssignmentsModule } from '../app-asset-assignments/app-asset-assignments.module';
import { AppInstancesModule } from '../app-instances/app-instances.module';
import { ApplicationsModule } from '../applications/applications.module';
import { AuditModule } from '../audit/audit.module';
import { StorageModule } from '../common/storage/storage.module';
import { CurrencyModule } from '../currency/currency.module';
import { IncidentsModule } from '../incidents/incidents.module';
import { InventoryNamesService } from '../inventory/inventory-names.service';
import { ItOpsSettingsModule } from '../it-ops-settings/it-ops-settings.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { UsersModule } from '../users/users.module';
import { CveNamesService } from '../vulnerabilities/cve-names.service';
import { TechnologyCatalogService } from './catalog/technology-catalog.service';
import { TechnologyCatalogSyncService } from './catalog/technology-catalog-sync.service';
import { KnownProductsController } from './known-products.controller';
import { KnownProductsService } from './known-products.service';
import { TechnologiesController } from './technologies.controller';
import { TechnologiesDeleteService } from './technologies-delete.service';
import { TechnologiesRelationsService } from './technologies-relations.service';
import { TechnologyCpeEventsModule } from './technology-cpe-events.module';
import { TechnologiesService } from './technologies.service';
import { SoftwareTypeChangeController } from './software-type-change.controller';
import { SoftwareTypeChangeService } from './software-type-change.service';
import { OperatingSystemService } from './operating-system.service';
import { TechnologyLinksCsvService } from './technology-links-csv.service';
import { TechnologyLinksService } from './technology-links.service';
import { TechnologyReachService } from './technology-reach.service';
import { UtilitiesController } from './utilities.controller';
import { UtilitiesService } from './utilities.service';
import { EndOfSupportController } from './reports/end-of-support.controller';
import { DeadlineActionLinksService } from './reports/deadline-action-links.service';
import { EndOfSupportService } from './reports/end-of-support.service';

/**
 * The technology layer (lot S): technologies, versions, the starting catalog, their links to
 * servers, applications and governance objects, and the deductions over the asset graph.
 * `TechnologyLinksService` and `TechnologyReachService` are exported for the assets, the
 * applications and the business processes, which read and write the links from their side.
 * `SoftwareTypeChangeController` changes what a software is: a technology, a utility or an application.
 * `KnownProductsService` says which product of the catalog or of CVE.org a record typed by hand is.
 * `TechnologyCatalogSyncService` keeps the adopted technologies up to date with the living catalog (lot C4).
 * `EndOfSupportService` is exported for the assistant's two report families, which read its rows.
 * `TechnologyCpeEvents` lives in `TechnologyCpeEventsModule`, re-exported here: the tenant baseline
 * imports that module too, so both catalog instances emit on the bus the vulnerability feed subscribes to.
 */
@Module({
  imports: [AppAssetAssignmentsModule, AppInstancesModule, TechnologyCpeEventsModule, AuditModule, PermissionsModule, forwardRef(() => UsersModule), StorageModule, ItOpsSettingsModule, CurrencyModule, IncidentsModule, forwardRef(() => ApplicationsModule), ScheduledTasksModule],
  // The report's and the known products' controllers first: their static paths are registered before `technologies/:id`.
  controllers: [EndOfSupportController, KnownProductsController, TechnologiesController, UtilitiesController, SoftwareTypeChangeController],
  providers: [
    TechnologiesService,
    TechnologyLinksService,
    TechnologyLinksCsvService,
    OperatingSystemService,
    TechnologyReachService,
    TechnologiesRelationsService,
    TechnologiesDeleteService,
    UtilitiesService,
    TechnologyCatalogService,
    CveNamesService,
    InventoryNamesService,
    KnownProductsService,
    TechnologyCatalogSyncService,
    EndOfSupportService,
    DeadlineActionLinksService,
    SoftwareTypeChangeService,
  ],
  exports: [TechnologiesService, TechnologiesDeleteService, SoftwareTypeChangeService, TechnologyLinksService, TechnologyLinksCsvService, OperatingSystemService, TechnologyReachService, TechnologyCatalogService, TechnologyCpeEventsModule, CveNamesService, InventoryNamesService, KnownProductsService, EndOfSupportService, DeadlineActionLinksService],
})
export class TechnologiesModule {}
