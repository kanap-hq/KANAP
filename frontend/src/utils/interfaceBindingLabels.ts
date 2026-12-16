import type { TFunction } from 'i18next';

/** A leg's role named for the person: the interface's source or target application, else the role's word. */
export function getRoleLabel(t: TFunction, role: string, sourceName?: string | null, targetName?: string | null): string {
  const r = String(role || '').toLowerCase();
  if (r === 'source') return sourceName || t('it:workspace.interface.flow.source');
  if (r === 'target') return targetName || t('it:workspace.interface.flow.target');
  if (r === 'middleware') return t('it:workspace.interface.flow.middleware');
  return role || '';
}

/** The authentication modes offered when the workspace's catalog has none. */
export const DEFAULT_AUTH_OPTIONS = [
  { code: 'service_account', labelKey: 'serviceAccount' },
  { code: 'oauth2', labelKey: 'oauth2' },
  { code: 'api_key', labelKey: 'apiKey' },
  { code: 'certificate', labelKey: 'certificate' },
  { code: 'none', labelKey: 'none' },
];
