import { forwardRef, Module } from '@nestjs/common';
import { AppAssetAssignmentsModule } from '../app-asset-assignments/app-asset-assignments.module';
import { AssetsModule } from '../assets/assets.module';
import { AuditModule } from '../audit/audit.module';
import { ItOpsSettingsModule } from '../it-ops-settings/it-ops-settings.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { TechnologiesModule } from '../technologies/technologies.module';
import { UsersModule } from '../users/users.module';
import { InventoryApplyService } from './inventory-apply.service';
import { InventoryController } from './inventory.controller';
import { InventoryFileService } from './inventory-file.service';
import { InventoryKadService } from './inventory-kad.service';
import { InventoryListsService } from './inventory-lists.service';
import { InventoryNamesService } from './inventory-names.service';
import { InventoryReadingService } from './inventory-reading.service';

/**
 * The software inventory (lot V6a of 26.12.5): what a source says runs on the servers, recognised,
 * decided once and written on the records when a person applies it. `InventoryReadingService` is what
 * a source calls (a file here, GLPI next); the lists and the application serve every source.
 */
@Module({
  imports: [AppAssetAssignmentsModule, AssetsModule, AuditModule, ItOpsSettingsModule, PermissionsModule, TechnologiesModule, forwardRef(() => UsersModule)],
  controllers: [InventoryController],
  providers: [InventoryKadService, InventoryNamesService, InventoryReadingService, InventoryListsService, InventoryApplyService, InventoryFileService],
  exports: [InventoryKadService, InventoryReadingService, InventoryListsService, InventoryApplyService],
})
export class InventoryModule {}
