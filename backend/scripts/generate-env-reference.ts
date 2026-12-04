/**
 * Writes the files the variable registry produces (backend/src/config/env-registry.ts):
 * infra/.env.onprem.example, the generated block of doc/help/docs/<language>/on-premise/configuration.md,
 * doc/help/docs/<language>/on-premise/configuration-reference.md and, from the settings pages registry
 * (backend/src/ai/ai-settings-pages.mirror.json), doc/help/docs/<language>/settings-map.md.
 *
 *   npm run env:generate               writes the files that differ
 *   npm run env:generate -- --check    writes nothing, names the files that differ, exits 1 if any
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { runEnvReferenceCommand } from '../src/config/env-registry-render';

const REPO_ROOT = path.resolve(__dirname, '..', '..');

process.exitCode = runEnvReferenceCommand(process.argv.slice(2).includes('--check'), {
  read: (file) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'),
  write: (file, content) => fs.writeFileSync(path.join(REPO_ROOT, file), content),
  log: (line) => console.log(line),
  error: (line) => console.error(line),
});
