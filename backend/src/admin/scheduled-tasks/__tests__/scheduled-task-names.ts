import * as fs from 'node:fs';
import * as path from 'node:path';
import * as assert from 'node:assert/strict';
import { backendPath } from '../../../common/__tests__/backend-root';

/** The name of every task given to `ScheduledTasksService.register`, a literal or a string constant. */
export function registeredTaskNames(): string[] {
  const files = sourceFiles(backendPath('src')).map((file) => ({ file, text: fs.readFileSync(file, 'utf8') }));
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
      else unresolved.push(`${path.relative(backendPath('src'), file)}: ${match[2]}`);
    }
  }
  assert.deepEqual(unresolved, [], `task names this spec cannot read: ${unresolved.join(', ')}`);
  return Array.from(new Set(names)).sort();
}

/** The TypeScript sources of the backend, the specs' own folder aside (they register nothing). */
function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [full] : [];
  });
}