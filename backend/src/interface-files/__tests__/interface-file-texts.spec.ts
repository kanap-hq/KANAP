import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { backendPath } from '../../common/__tests__/backend-root';

/**
 * The sentences of the interface file. Every code the interface file answers with (a row of its
 * report, a warning, a gap to confirm, a refused request, an export warning) has its sentence in the
 * four languages of the interface (`frontend/src/locales/<lang>/errors.json`, which the import
 * dialog and the request errors translate), with the same variables as the English one: the screen
 * never shows the server's English text or a code.
 *
 * It reads files outside its own folder: `backendPath()`, never `__dirname`.
 */

const LANGUAGES = ['en', 'fr', 'de', 'es'] as const;
const CODE = /['"](INTERFACE_FILE_[A-Z0-9_]+)['"]/g;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
    return entry.isFile() && entry.name.endsWith('.ts') ? [full] : [];
  });
}

/** Every code of the folder, with a file that names it. */
function interfaceFileCodes(): Map<string, string> {
  const codes = new Map<string, string>();
  for (const file of sourceFiles(backendPath('src', 'interface-files'))) {
    for (const match of fs.readFileSync(file, 'utf8').matchAll(CODE)) {
      if (!codes.has(match[1])) codes.set(match[1], path.relative(backendPath(), file));
    }
  }
  return codes;
}

const variables = (text: string) => [...new Set([...text.matchAll(/\{\{\s*([a-z_]+)/gi)].map((match) => match[1]))].sort();

function everyCodeHasItsSentence() {
  const codes = interfaceFileCodes();
  // The scan itself: the rows of the report, the gaps and the refusals of a request.
  assert.ok(codes.size >= 28, `codes found: ${codes.size}`);
  for (const code of ['INTERFACE_FILE_VALUE_INVALID', 'INTERFACE_FILE_SHARED_CHANGE', 'INTERFACE_FILE_TOO_HEAVY', 'INTERFACE_FILE_MISSING', 'INTERFACE_FILE_TOO_MANY_ROWS']) {
    assert.ok(codes.has(code), code);
  }
  const phrases = Object.fromEntries(LANGUAGES.map((language) => [language,
    JSON.parse(fs.readFileSync(backendPath('..', 'frontend', 'src', 'locales', language, 'errors.json'), 'utf8')) as Record<string, unknown>]));
  const text = (language: string, key: string) => {
    const value = phrases[language][key];
    return typeof value === 'string' && value.trim() !== '' ? value : null;
  };
  const missing: string[] = [];
  const different: string[] = [];
  for (const [code, file] of codes) {
    // The sentence and its variants: a count (`_one`, `_other`), a context (`_bare`, `_application`...).
    const keys = Object.keys(phrases.en).filter((key) => key === code || (key.startsWith(`${code}_`) && !codes.has(key)));
    if (!keys.length) missing.push(`en: ${code} (${file})`);
    for (const language of LANGUAGES) {
      for (const key of keys) {
        const sentence = text(language, key);
        if (!sentence) missing.push(`${language}: ${key} (${file})`);
        else if (variables(sentence).join() !== variables(text('en', key) ?? '').join()) different.push(`${language}: ${key}`);
      }
    }
  }
  assert.deepEqual(missing, [], 'every code of the interface file has its sentence in errors.json, in the four languages');
  assert.deepEqual(different, [], 'each sentence names the same values in every language');
  console.log(`  ${codes.size} codes of the interface file, each with its sentence in the four languages: OK`);
}

everyCodeHasItsSentence();
console.log('interface-file-texts.spec: ok');
