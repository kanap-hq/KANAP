import { Global, Module } from '@nestjs/common';
import { ItOpsSettingsModule } from '../it-ops-settings/it-ops-settings.module';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { IsolatedInterfaceEditor } from './isolated-interface-editor';

/** The editor of the three interface tabs (`InterfaceChangesService`). The application always
 * composes it, in both deployment modes. */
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
