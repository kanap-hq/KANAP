import type { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';

// Only the explicitly composed editor server provides this capability.
export class IsolatedInterfaceEditor {
  constructor(readonly settings: ItOpsSettingsService) {}
}
