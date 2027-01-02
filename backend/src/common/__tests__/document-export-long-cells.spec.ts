import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildMarkdown, labelsFor } from '../../incidents/services/incident-report.service';
import { DocumentExportService } from '../document-export.service';

// A long text in a table cell: the whole of it reaches the PDF, page after page, and its length does not
// make the export fail. The tree handed to the Typst writer is checked everywhere; the PDF itself is read
// where Pandoc, Typst and pdftotext are installed.

const str = (text: string) => ({ t: 'Str', c: text });
const SPACE = { t: 'Space' };
const words = (list: string[]) => list.flatMap((word, index) => (index ? [SPACE, str(word)] : [str(word)]));
const cell = (inlines: any[]) => [['', [], []], { t: 'AlignDefault' }, 1, 1, [{ t: 'Plain', c: inlines }]];
const row = (...cells: any[]) => [['', [], []], cells];
const DEFAULT_WIDTH = { t: 'ColWidthDefault' };

function table(widths: any[], head: any[], rows: any[]): any {
  return {
    t: 'Table',
    c: [['', [], []], [null, []], widths.map((width) => [{ t: 'AlignDefault' }, width]), [['', [], []], [head]],
      [[['', [], []], 0, [], rows]], [['', [], []], []]],
  };
}

const fit = (node: any) => {
  (new DocumentExportService() as any).fitTableCells([node]);
  return node;
};
const isBreakable = (one: any) => one[0][2].some(([key, value]: string[]) => key === 'typst:breakable' && value === 'true');

function testOnlyWordsThatMayOverflowAreMeasured() {
  const share = { t: 'ColWidth', c: 41 / 132 };
  const node = fit(table([share], row(cell(words(['Content']))), [
    row(cell([...words(['The', 'mail', 'server', 'restarts', 'on']), SPACE,
      { t: 'Link', c: [['', [], []], [str('https://monitoring.example.com/a?b=1&c="2"')], ['https://monitoring.example.com', '']] }])),
  ]));
  const inlines = node.c[4][0][3][0][1][0][4][0].c;
  assert.deepEqual(inlines.slice(0, 9).map((inline: any) => inline.t), ['Str', 'Space', 'Str', 'Space', 'Str', 'Space', 'Str', 'Space', 'Str']);
  const [address] = inlines.at(-1).c[1];
  assert.equal(address.t, 'RawInline');
  assert.match(address.c[1], /^#fitted-word\(122\.\d\dpt, "https:\/\/monitoring\.example\.com\/a\?b=1&c=\\"2\\""\);$/);

  const plain = fit(table([DEFAULT_WIDTH], row(cell(words(['A']))), [row(cell(words(['x'.repeat(300)])))]));
  assert.equal(plain.c[4][0][3][0][1][0][4][0].c[0].t, 'Str', 'a table without declared widths keeps its words');
}

function testOnlyATallRowMayBreak() {
  const note = words(Array.from({ length: 300 }, (_, index) => `word${index}`));
  const node = fit(table([DEFAULT_WIDTH, DEFAULT_WIDTH], row(cell([str('A')]), cell([str('B')])), [
    row(cell([str('short')]), cell([str('row')])),
    row(cell([str('tall')]), cell(note)),
  ]));
  const [short, tall] = node.c[4][0][3];
  assert.deepEqual(short[1].map(isBreakable), [false, false]);
  assert.deepEqual(tall[1].map(isBreakable), [true, true], 'every cell of the row, or Typst keeps it whole');

  // Typst never splits a header line.
  const headed = fit(table([DEFAULT_WIDTH], row(cell(note)), [row(cell([str('a')]))]));
  assert.equal(headed.c[3][1].length, 0);
  assert.equal(headed.c[4][0][3].length, 2);
  assert.deepEqual(headed.c[4][0][3][0][1].map(isBreakable), [true]);
}

function testALongTextIsCutWithoutLosingAWord() {
  const list = Array.from({ length: 5_000 }, (_, index) => `w${index}`);
  const inlines = words(list);
  inlines[1_501] = { t: 'LineBreak' };
  const node = fit(table([DEFAULT_WIDTH], row(cell([str('A')])), [row(cell(inlines))]));
  const blocks = node.c[4][0][3][0][1][0][4];
  assert.ok(blocks.length > 2);
  assert.ok(blocks.every((block: any) => block.t === 'Para' && block.c.length <= 2_000));
  assert.equal(blocks[0].c.at(-1).c, 'w750', 'a line break of the text is the first choice');
  assert.deepEqual(blocks.flatMap((block: any) => block.c.filter((inline: any) => inline.t === 'Str').map((inline: any) => inline.c)), list);
}

function onPath(name: string, ...args: string[]): boolean {
  try {
    execFileSync(name, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function pdfText(markdown: string): Promise<string> {
  const { buffer } = await new DocumentExportService().exportMarkdown(markdown, 'pdf', 'Report');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kanap-long-cells-'));
  try {
    await fs.writeFile(path.join(dir, 'report.pdf'), buffer);
    return execFileSync('pdftotext', ['-raw', path.join(dir, 'report.pdf'), '-'], { maxBuffer: 64 * 1024 * 1024 }).toString();
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

const MIXED = ['the', 'mail', 'server', 'restarts', 'R&D', 'Donaudampfschifffahrtsgesellschaftskapitän',
  'jean_paul.martin@infrastructure.example-group.com', 'https://monitoring.example.com/alerts/2026/main_server?view=full&period=24h'];

/** A note of `count` words, one in ten numbered. */
function note(count: number, vocabulary: string[]): string {
  const body = Array.from({ length: count }, (_, index) => (index % 10 ? vocabulary[index % vocabulary.length] : `n${index}n`));
  return ['FIRSTWORD', ...body, 'LASTWORD'].join(' ');
}

function report(content: string): string {
  const at = '2026-12-03T08:05:00.000Z';
  return buildMarkdown({
    incident: { item_number: 12, title: 'Outage', severity: 'major', status: 'resolved', detected_at: at },
    entries: [{ kind: 'note', content, changed_fields: null, occurred_at: at, created_at: at, author_name: 'jean_paul.martin@example.com' }],
    attachments: [],
  } as any, 'en', labelsFor('en'), 'Europe/Paris');
}

function assertWhole(text: string, source: string, label: string) {
  const read = text.replace(/\s+/g, '');
  let position = 0;
  for (const marker of source.match(/FIRSTWORD|LASTWORD|\bn\d+n\b/g)!) {
    const found = read.indexOf(marker, position);
    assert.ok(found >= 0, `${label}: ${marker} is missing from the PDF, or out of order`);
    position = found;
  }
  assert.equal(text.includes('\u200b'), false, `${label}: no zero-width space`);
  assert.equal(text.includes('&amp;'), false, label);
}

async function testRealPdfKeepsTheWholeText() {
  if (!onPath('pandoc', '--version') || !onPath('typst', '--version') || !onPath('pdftotext', '-v')) {
    console.log('long cells: pandoc, typst or pdftotext is not on PATH, real export skipped');
    return;
  }
  const plain = MIXED.slice(0, 5);
  for (const [count, vocabulary] of [[300, plain], [550, plain], [2_000, plain], [300, MIXED], [550, MIXED], [2_000, MIXED]] as const) {
    const source = note(count, vocabulary as string[]);
    assertWhole(await pdfText(report(source)), source, `note of ${count} words`);
  }
  // The longest note an export accepts (one million bytes).
  const perWord = (Buffer.byteLength(report(note(20_000, MIXED))) - Buffer.byteLength(report(note(10_000, MIXED)))) / 10_000;
  const longest = note(Math.floor(980_000 / perWord), MIXED);
  assertWhole(await pdfText(report(longest)), longest, 'longest note');

  const other = note(1_500, plain);
  assertWhole(await pdfText(`| A | B |\n|---|---|\n| a | ${other} |\n| b | c |`), other, 'cell of a document');
  assertWhole(await pdfText(`| A | ${other} |\n|---|---|\n| a | b |`), other, 'header cell of a document');
}

async function run() {
  testOnlyWordsThatMayOverflowAreMeasured();
  testOnlyATallRowMayBreak();
  testALongTextIsCutWithoutLosingAWord();
  await testRealPdfKeepsTheWholeText();
  console.log('document-export-long-cells.spec.ts: ok');
}

void run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
