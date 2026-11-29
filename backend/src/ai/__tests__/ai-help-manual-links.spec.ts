import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { findHelpManualRoot, parseHelpPage } from '../ai-help-manual.service';
import type { AiScreenLanguage } from '../ai-unread-families';

// Every link between the pages of the user manual (doc/help/docs/{en,fr,de,es}) leads to a page
// that exists and, when it names one, to an anchor of that page. Anchors are computed as MkDocs
// gives them (parseHelpPage). Links to other sites, mail addresses, absolute paths and images are
// left out, as are code blocks and code spans.

const LANGUAGES: readonly AiScreenLanguage[] = ['en', 'fr', 'de', 'es'];

type Link = { line: number; target: string };

/** The inline links of a page, outside code blocks, code spans and images. */
function pageLinks(markdown: string): Link[] {
  const links: Link[] = [];
  let fence: string | null = null;
  markdown.replace(/\r\n?/g, '\n').split('\n').forEach((raw, index) => {
    const fenceMatch = raw.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1][0];
      else if (fenceMatch[1][0] === fence) fence = null;
      return;
    }
    if (fence) return;
    const line = raw.replace(/(`+)[\s\S]*?\1/g, '');
    for (const match of line.matchAll(/(!?)\[(?:[^\[\]]|\[[^\]]*\])*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
      if (match[1] === '!') continue;
      links.push({ line: index + 1, target: match[2] });
    }
  });
  return links;
}

/** Leads nowhere checked here: another site, a mail address, an absolute path. */
function isOutside(target: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('/');
}

/** The ids a page offers: its headings as MkDocs names them, and the ids set by hand. */
function pageAnchors(language: AiScreenLanguage, pagePath: string, markdown: string): Set<string> {
  const ids = new Set(parseHelpPage(language, pagePath, markdown).sections.map((section) => section.id));
  for (const match of markdown.matchAll(/\{\s*#([\w-]+)[^}]*\}/g)) ids.add(match[1]);
  for (const match of markdown.matchAll(/\sid="([^"]+)"/g)) ids.add(match[1]);
  return ids;
}

function listPages(root: string, dir = ''): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true })
    .flatMap((entry) => {
      const relative = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) return listPages(root, relative);
      return entry.isFile() && entry.name.endsWith('.md') ? [relative] : [];
    })
    .sort();
}

/** Every link of the manual that leads to no page or to no anchor: `language/file:line → target`. */
function brokenLinks(root: string): string[] {
  const broken: string[] = [];
  for (const language of LANGUAGES) {
    const base = path.join(root, language);
    const texts = new Map<string, string>();
    const read = (file: string) => {
      if (!texts.has(file)) texts.set(file, fs.readFileSync(path.join(base, file), 'utf8'));
      return texts.get(file)!;
    };
    const anchors = new Map<string, Set<string>>();
    const anchorsOf = (file: string) => {
      if (!anchors.has(file)) anchors.set(file, pageAnchors(language, file.replace(/\.md$/, ''), read(file)));
      return anchors.get(file)!;
    };
    for (const file of listPages(base)) {
      for (const { line, target } of pageLinks(read(file))) {
        if (isOutside(target)) continue;
        const hashAt = target.indexOf('#');
        const pathPart = hashAt === -1 ? target : target.slice(0, hashAt);
        const anchor = hashAt === -1 ? '' : decodeURIComponent(target.slice(hashAt + 1));
        const resolved = pathPart ? path.posix.normalize(path.posix.join(path.posix.dirname(file), pathPart)) : file;
        const where = `${language}/${file}:${line} → ${target}`;
        if (resolved.startsWith('..') || !fs.existsSync(path.join(base, resolved)) || fs.statSync(path.join(base, resolved)).isDirectory()) {
          broken.push(where);
          continue;
        }
        if (!anchor || !resolved.endsWith('.md')) continue;
        if (!anchorsOf(resolved).has(anchor)) broken.push(where);
      }
    }
  }
  return broken;
}

function testTheLinkReader() {
  const sample = [
    'See [Users](users.md) and [a role](roles.md#role-types "Roles").',
    '![A screen](images/screen.png) [mail](mailto:help@example.com) [site](https://example.com)',
    '`[not a link](nowhere.md)`',
    '```',
    '[in a block](nowhere.md)',
    '```',
    '[here](#tips)',
  ].join('\n');
  assert.deepEqual(pageLinks(sample), [
    { line: 1, target: 'users.md' },
    { line: 1, target: 'roles.md#role-types' },
    { line: 2, target: 'mailto:help@example.com' },
    { line: 2, target: 'https://example.com' },
    { line: 7, target: '#tips' },
  ]);
  assert.equal(isOutside('mailto:help@example.com'), true);
  assert.equal(isOutside('https://example.com'), true);
  assert.equal(isOutside('/api/docs'), true);
  assert.equal(isOutside('roles.md#role-types'), false);
}

function testEveryLinkOfTheManualLeadsSomewhere() {
  const root = findHelpManualRoot();
  assert.ok(root, 'the user manual is found');
  for (const language of LANGUAGES) assert.ok(fs.existsSync(path.join(root!, language, 'index.md')), language);
  const broken = brokenLinks(root!);
  if (broken.length) console.error(`Links that lead nowhere (${broken.length}):\n${broken.join('\n')}`);
  assert.deepEqual(broken, []);
}

testTheLinkReader();
testEveryLinkOfTheManualLeadsSomewhere();
