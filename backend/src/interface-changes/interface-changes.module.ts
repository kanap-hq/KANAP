import { Module, forwardRef } from '@nestjs/common';
import { AppInstancesModule } from '../app-instances/app-instances.module';
import { InterfaceBindingsModule } from '../interface-bindings/interface-bindings.module';
import { InterfacesModule } from '../interfaces/interfaces.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { UsersModule } from '../users/users.module';
import { InterfaceChangesController } from './interface-changes.controller';
import { InterfaceChangesService } from './interface-changes.service';

@Module({
  imports: [InterfacesModule, InterfaceBindingsModule, AppInstancesModule, PermissionsModule, forwardRef(() => UsersModule)],
  providers: [InterfaceChangesService],
  controllers: [InterfaceChangesController],
})
export class InterfaceChangesModule {}
