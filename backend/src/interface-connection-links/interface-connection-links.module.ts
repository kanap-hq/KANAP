import { Module, forwardRef } from '@nestjs/common';
import { PermissionsModule } from '../permissions/permissions.module';
import { UsersModule } from '../users/users.module';
import { InterfaceConnectionLinksController } from './interface-connection-links.controller';

@Module({
  imports: [PermissionsModule, forwardRef(() => UsersModule)],
  controllers: [InterfaceConnectionLinksController],
})
export class InterfaceConnectionLinksModule {}
