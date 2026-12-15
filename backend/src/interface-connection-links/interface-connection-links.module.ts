import { Module, forwardRef } from '@nestjs/common';
import { ItOpsSettingsModule } from '../it-ops-settings/it-ops-settings.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { UsersModule } from '../users/users.module';
import { InterfaceConnectionLinksController } from './interface-connection-links.controller';

@Module({
  imports: [PermissionsModule, ItOpsSettingsModule, forwardRef(() => UsersModule)],
  controllers: [InterfaceConnectionLinksController],
})
export class InterfaceConnectionLinksModule {}
