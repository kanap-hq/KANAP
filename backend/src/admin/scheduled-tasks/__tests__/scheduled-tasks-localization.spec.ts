import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { backendPath } from '../../../common/__tests__/backend-root';
import { registeredTaskNames } from './scheduled-task-names';

// The scheduled tasks page writes each task's description in the person's language, found by the
// task's name in `admin:scheduledTasks.descriptions` (the server's own `description` stays in
// English, for the logs). Every task the server registers has its sentence in the four languages,
// and no sentence names a task the server no longer registers. A new task fails here until it is
// described. This spec reads files outside `backend/` (the frontend locale files), so
// `ci-changes.sh` runs the backend suite when `frontend/src/locales/*/admin.json` changes.

const LANGUAGES = ['en', 'fr', 'de', 'es'] as const;
const LOCALES = path.join(backendPath(), '..', 'frontend', 'src', 'locales');

function descriptions(language: string): Record<string, unknown> {
  const admin = JSON.parse(fs.readFileSync(path.join(LOCALES, language, 'admin.json'), 'utf8')) as Record<string, any>;
  const found = admin.scheduledTasks?.descriptions;
  assert.ok(found && typeof found === 'object', `${language}: scheduledTasks.descriptions exists`);
  return found as Record<string, unknown>;
}

function run() {
  const tasks = registeredTaskNames();
  // The scan reads the registrations: finding none would pass for a broken pattern.
  assert.ok(tasks.length >= 20, `expected the registered tasks, found ${tasks.length}`);
  const missing: string[] = [];
  const unknown: string[] = [];
  for (const language of LANGUAGES) {
    const texts = descriptions(language);
    for (const task of tasks) {
      const text = texts[task];
      if (typeof text !== 'string' || text.trim() === '') missing.push(`${language}: ${task}`);
    }
    for (const key of Object.keys(texts)) if (!tasks.includes(key)) unknown.push(`${language}: ${key}`);
  }
  assert.deepEqual(missing, [], `scheduled tasks without a description in the four languages: ${missing.join(', ')}`);
  assert.deepEqual(unknown, [], `descriptions of tasks the server does not register: ${unknown.join(', ')}`);
  console.log(`  ${tasks.length} scheduled tasks described in ${LANGUAGES.length} languages: OK`);
  console.log('scheduled-tasks-localization.spec: ok');
}

try {
  run();
} catch (error) {
  console.error(error);
  process.exit(1);
}
