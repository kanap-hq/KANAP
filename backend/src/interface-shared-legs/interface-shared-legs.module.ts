import { Module, forwardRef } from '@nestjs/common';
import { PermissionsModule } from '../permissions/permissions.module';
import { UsersModule } from '../users/users.module';
import { InterfaceSharedLegsController } from './interface-shared-legs.controller';

@Module({
  imports: [PermissionsModule, forwardRef(() => UsersModule)],
  controllers: [InterfaceSharedLegsController],
})
export class InterfaceSharedLegsModule {}
