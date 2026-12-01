import { Module } from '@nestjs/common';
import { AiModule } from '../../ai/ai.module';
import { PermissionsModule } from '../../permissions/permissions.module';
import { UsersModule } from '../../users/users.module';
import { AuditModule } from '../audit.module';
import { InstallationSettingsHistoryController, SettingsHistoryController } from './settings-history.controller';
import { SettingsHistoryService } from './settings-history.service';

/**
 * The history of a settings page. It reads who opens a page as the assistant's `find_setting`
 * does (`AiPolicyService`), hence the AI module; nothing imports this module except `AppModule`,
 * so no module cycle forms.
 */
@Module({
  imports: [AuditModule, AiModule, PermissionsModule, UsersModule],
  controllers: [SettingsHistoryController, InstallationSettingsHistoryController],
  providers: [SettingsHistoryService],
})
export class SettingsHistoryModule {}
