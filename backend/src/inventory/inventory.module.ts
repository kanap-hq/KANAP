import { forwardRef, Module } from '@nestjs/common';
import { ScheduledTasksModule } from '../admin/scheduled-tasks/scheduled-tasks.module';
import { AppInstancesModule } from '../app-instances/app-instances.module';
import { ApplicationsModule } from '../applications/applications.module';
import { AppAssetAssignmentsModule } from '../app-asset-assignments/app-asset-assignments.module';
import { AssetsModule } from '../assets/assets.module';
import { AuditModule } from '../audit/audit.module';
import { ItOpsSettingsModule } from '../it-ops-settings/it-ops-settings.module';
import { LocationsModule } from '../locations/locations.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { TechnologiesModule } from '../technologies/technologies.module';
import { UsersModule } from '../users/users.module';
import { GlpiInventoryConfigService } from './glpi/glpi-inventory-config.service';
import { GlpiInventoryService } from './glpi/glpi-inventory.service';
import { GlpiScheduledReadService } from './glpi/glpi-scheduled-read.service';
import { InventoryApplyService } from './inventory-apply.service';
import { InventoryController } from './inventory.controller';
import { InventoryFileService } from './inventory-file.service';
import { InventoryKadService } from './inventory-kad.service';
import { InventoryListsService } from './inventory-lists.service';
import { InventoryNamesService } from './inventory-names.service';
import { InventoryReadingService } from './inventory-reading.service';
import { SoftwareRecords } from './software-records';

/**
 * The software inventory (lot V6a of 26.12.5): what a source says runs on the servers, recognised,
 * decided once and written on the records when a person applies it. `InventoryReadingService` is what
 * a source calls (a file, or GLPI in `glpi/`); the lists and the application serve every source.
 */
@Module({
  imports: [AppAssetAssignmentsModule, AppInstancesModule, ApplicationsModule, AssetsModule, AuditModule, ItOpsSettingsModule, LocationsModule, PermissionsModule, ScheduledTasksModule, TechnologiesModule, forwardRef(() => UsersModule)],
  controllers: [InventoryController],
  providers: [InventoryKadService, InventoryNamesService, InventoryReadingService, InventoryListsService, InventoryApplyService, InventoryFileService, SoftwareRecords, GlpiInventoryConfigService, GlpiInventoryService, GlpiScheduledReadService],
  exports: [InventoryKadService, InventoryReadingService, InventoryListsService, InventoryApplyService],
})
export class InventoryModule {}
