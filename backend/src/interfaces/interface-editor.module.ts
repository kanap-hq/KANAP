import { Global, Module } from '@nestjs/common';
import { ItOpsSettingsModule } from '../it-ops-settings/it-ops-settings.module';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { IsolatedInterfaceEditor } from './isolated-interface-editor';

/** The editor of the three interface tabs, for commands, copies, versions, series and files.
 * The application always composes it. No request parameter, tenant preference or client header
 * grants it. A service built without it (a spec) keeps the simple-route writer. */
@Global()
@Module({
  imports: [ItOpsSettingsModule],
  providers: [{
    provide: IsolatedInterfaceEditor,
    useFactory: (settings: ItOpsSettingsService) => new IsolatedInterfaceEditor(settings),
    inject: [ItOpsSettingsService],
  }],
  exports: [IsolatedInterfaceEditor],
})
export class InterfaceEditorModule {}
