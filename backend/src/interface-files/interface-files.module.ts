import { Module, forwardRef } from '@nestjs/common';
import { InterfaceBindingsModule } from '../interface-bindings/interface-bindings.module';
import { InterfacesModule } from '../interfaces/interfaces.module';
import { ItOpsSettingsModule } from '../it-ops-settings/it-ops-settings.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { UsersModule } from '../users/users.module';
import { InterfaceFileExportService } from './interface-file-export';
import { InterfaceFileLoadService } from './interface-file-load';
import { InterfaceFilesController } from './interface-files.controller';

@Module({
  imports: [InterfacesModule, InterfaceBindingsModule, ItOpsSettingsModule, PermissionsModule, forwardRef(() => UsersModule)],
  controllers: [InterfaceFilesController],
  providers: [InterfaceFileExportService, InterfaceFileLoadService],
})
export class InterfaceFilesModule {}
