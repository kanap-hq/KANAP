import { Module, forwardRef } from '@nestjs/common';
import { InterfacesModule } from '../interfaces/interfaces.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { UsersModule } from '../users/users.module';
import { InterfaceFilesController } from './interface-files.controller';

@Module({
  imports: [InterfacesModule, PermissionsModule, forwardRef(() => UsersModule)],
  controllers: [InterfaceFilesController],
})
export class InterfaceFilesModule {}
