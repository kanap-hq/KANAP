import { Module, forwardRef } from '@nestjs/common';
import { AppInstancesModule } from '../app-instances/app-instances.module';
import { InterfaceBindingsModule } from '../interface-bindings/interface-bindings.module';
import { InterfaceSeriesService } from '../interface-series/interface-series.service';
import { InterfacesModule } from '../interfaces/interfaces.module';
import { ItOpsSettingsModule } from '../it-ops-settings/it-ops-settings.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { UsersModule } from '../users/users.module';
import { InterfaceChangesController } from './interface-changes.controller';
import { InterfaceChangesService } from './interface-changes.service';

@Module({
  imports: [InterfacesModule, InterfaceBindingsModule, AppInstancesModule, ItOpsSettingsModule, PermissionsModule, forwardRef(() => UsersModule)],
  providers: [InterfaceChangesService, InterfaceSeriesService],
  controllers: [InterfaceChangesController],
  exports: [InterfaceChangesService],
})
export class InterfaceChangesModule {}
