import type { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';

// No application module provides this capability. Isolated tests supply it
// directly when composing their Nest application, never via HTTP or config.
export class IsolatedInterfaceEditor {
  constructor(readonly settings: ItOpsSettingsService) {}
}
