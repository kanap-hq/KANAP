import { Global, Module } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ItOpsSettingsModule } from '../it-ops-settings/it-ops-settings.module';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { IsolatedInterfaceEditor } from './isolated-interface-editor';

/** One server composition for commands, copies, versions, series and files.
 * No request parameter, tenant preference or client header grants this capability. */
@Global()
@Module({
  imports: [ItOpsSettingsModule],
  providers: [{
    provide: IsolatedInterfaceEditor,
    useFactory: async (settings: ItOpsSettingsService, db: DataSource) => {
      // A worker or an installation using a separate migration job can skip startup migrations.
      if (await db.showMigrations()) throw new Error('Apply pending migrations before enabling the interface editor.');
      return new IsolatedInterfaceEditor(settings);
    },
    inject: [ItOpsSettingsService, DataSource],
  }],
  exports: [IsolatedInterfaceEditor],
})
export class InterfaceEditorModule {}
