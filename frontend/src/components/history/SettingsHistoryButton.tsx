import { SETTINGS_PAGES } from '../../settings/pages';
import { RecordHistoryButton } from './RecordHistoryButton';

/**
 * The History button of a settings page, last in its header: the record history panel, with the
 * changes of this page's settings. The API decides who reads it (whoever opens the page) and what an
 * entry shows. A page of the installation or of the platform reads its history under the
 * installation's guard.
 */
export function settingsHistoryUrl(pageId: string): string {
  const scope = SETTINGS_PAGES.find((entry) => entry.id === pageId)?.scope;
  const root = scope === 'installation' || scope === 'platform' ? '/admin/installation/pages' : '/settings/pages';
  return `${root}/${encodeURIComponent(pageId)}/history`;
}

export function SettingsHistoryButton({ pageId }: { pageId: string }) {
  return <RecordHistoryButton settingsPage={pageId} url={settingsHistoryUrl(pageId)} />;
}

export default SettingsHistoryButton;
