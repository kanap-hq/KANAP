import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { backendPath } from '../../../common/__tests__/backend-root';

// The scheduled tasks page writes each task's description in the person's language, found by the
// task's name in `admin:scheduledTasks.descriptions` (the server's own `description` stays in
// English, for the logs). Every task the server registers has its sentence in the four languages,
// and no sentence names a task the server no longer registers. A new task fails here until it is
// described. This spec reads files outside `backend/` (the frontend locale files), so
// `ci-changes.sh` runs the backend suite when `frontend/src/locales/*/admin.json` changes.

const LANGUAGES = ['en', 'fr', 'de', 'es'] as const;
const SOURCES = backendPath('src');
const LOCALES = path.join(backendPath(), '..', 'frontend', 'src', 'locales');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [full] : [];
  });
}

/** The name of every task given to `ScheduledTasksService.register`, a literal or a string constant. */
function registeredTaskNames(): string[] {
  const files = sourceFiles(SOURCES).map((file) => ({ file, text: fs.readFileSync(file, 'utf8') }));
  const constants = new Map<string, string>();
  for (const { text } of files) {
    for (const match of text.matchAll(/\bconst ([A-Z][A-Z0-9_]*)\s*=\s*'([^']+)'/g)) constants.set(match[1], match[2]);
  }
  const names: string[] = [];
  const unresolved: string[] = [];
  for (const { file, text } of files) {
    for (const match of text.matchAll(/scheduledTasks\??\.register\(\{\s*name:\s*(?:'([^']+)'|([A-Z][A-Z0-9_]*))/g)) {
      const name = match[1] ?? constants.get(match[2]);
      if (name) names.push(name);
      else unresolved.push(`${path.relative(SOURCES, file)}: ${match[2]}`);
    }
  }
  assert.deepEqual(unresolved, [], `task names this spec cannot read: ${unresolved.join(', ')}`);
  return Array.from(new Set(names)).sort();
}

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
