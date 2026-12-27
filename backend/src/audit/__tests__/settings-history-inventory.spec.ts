import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { backendPath } from '../../common/__tests__/backend-root';
import { SETTINGS_PAGES_MIRROR } from '../../ai/ai-settings-pages';
import { assertPayloadKey } from '../record-history.inventory';
import { SETTINGS_HISTORY, settingsHistoryLabels } from '../settings-history/registry';

/**
 * Every page of the settings page registry (its server mirror) has its line in the settings
 * history registry: its sources, or the reason it has none. A source names a label some writer of
 * the backend writes, an allow-list, a card the page declares, and installation settings only on a
 * page that holds some.
 */

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'migrations' ? [] : sourceFiles(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

function writtenLabels(): Set<string> {
  const labels = new Set<string>();
  for (const file of sourceFiles(backendPath('src'))) {
    for (const match of fs.readFileSync(file, 'utf8').matchAll(/\btable: '([a-z_]+)'/g)) labels.add(match[1]);
  }
  return labels;
}

function testEveryPageOnce() {
  const mirrorIds = SETTINGS_PAGES_MIRROR.pages.map((page) => page.id).sort();
  const lines = SETTINGS_HISTORY.map((entry) => entry.page);
  assert.equal(new Set(lines).size, lines.length, 'one line per page');
  assert.deepEqual([...lines].sort(), mirrorIds, 'every page of the settings page registry has its line, and no other');
  for (const entry of SETTINGS_HISTORY) {
    if ('reason' in entry) {
      assert.ok(entry.reason.trim().length > 10, `${entry.page}: the reason is written`);
    } else {
      assert.ok(entry.sources.length > 0, `${entry.page}: a line with sources has sources`);
    }
  }
}

function testSources() {
  const written = writtenLabels();
  for (const entry of SETTINGS_HISTORY) {
    if (!('sources' in entry)) continue;
    const page = SETTINGS_PAGES_MIRROR.pages.find((candidate) => candidate.id === entry.page)!;
    for (const source of entry.sources) {
      assert.ok(written.has(source.label), `${entry.page}: some writer writes "${source.label}"`);
      assert.ok(source.keys.length > 0, `${entry.page} (${source.label}): an allow-list`);
      for (const key of source.keys) assert.ok(!/(^|_)(password|secret|token|api_key)$/.test(key) || /^has_|_set$|_replaced$/.test(key), `${entry.page}: "${key}" is a presence, never a secret`);
      for (const key of source.names ?? []) assert.ok(source.keys.includes(key), `${entry.page} (${source.label}): "${key}", which names a row, leaves the server`);
      if (source.where) {
        assert.doesNotThrow(() => assertPayloadKey(source.where!.key), `${entry.page}: the payload key is a column name`);
        assert.ok(source.where.values.length > 0, `${entry.page}: the required values are listed`);
      }
      for (const card of typeof source.card === 'string' ? [source.card] : source.card ?? []) {
        const setting = page.settings.find((candidate) => candidate.key === card);
        assert.ok(setting?.open, `${entry.page}: "${card}" is a setting of a card of the page`);
      }
      if (source.installation) {
        assert.ok(page.settings.some((setting) => setting.installation), `${entry.page}: holds installation settings`);
      }
    }
  }
}

function testLabels() {
  const labels = settingsHistoryLabels();
  assert.ok(labels.includes('tenants') && labels.includes('installation_email_settings'), 'the Settings filter reads the labels of the registry');
  for (const label of ['users', 'roles', 'user_data_access', 'user_roles']) {
    assert.ok(!labels.includes(label), `"${label}" keeps its own filter`);
  }
}

testEveryPageOnce();
testSources();
testLabels();
console.log('settings-history-inventory.spec: ok');
