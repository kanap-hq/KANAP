import type { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';

// The editor of the three interface tabs: `InterfaceEditorModule` composes it in every deployment.
export class IsolatedInterfaceEditor {
  constructor(readonly settings: ItOpsSettingsService) {}
}
