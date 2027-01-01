import * as assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { escapeMd } from '../../incidents/services/incident-report.service';
import { DocumentExportService } from '../document-export.service';

// Pandoc leaves the Markdown escapes and the character references of a bare URL in its text and its
// target. Every export (a document, an incident report) writes the address as the person typed it.
// The two Pandoc calls are replaced: the first answers with the tree Pandoc 3 gives, the second keeps
// what it receives.

const URL = 'https://host.example/a_b?x=1&y=2#part';

/** The blocks the writer receives for what the reader gives, in `format`. */
async function written(blocks: unknown[], format: 'pdf' | 'docx' | 'odt'): Promise<any[]> {
  const service = new DocumentExportService();
  let received: any[] = [];
  (service as any).normalizeOdtImageFrames = async () => undefined;
  (service as any).runPandoc = async (args: string[]) => {
    const output = args[args.indexOf('--output') + 1];
    if (args[args.indexOf('--to') + 1] === 'json') {
      await fs.writeFile(output, JSON.stringify({ 'pandoc-api-version': [1, 23, 1], meta: {}, blocks }), 'utf8');
    } else {
      received = JSON.parse(await fs.readFile(args[args.length - 1], 'utf8')).blocks;
      await fs.writeFile(output, 'fake');
    }
  };
  await service.exportMarkdown('text', format, 'Report');
  return received;
}

const str = (text: string) => ({ t: 'Str', c: text });
const link = (inlines: unknown[], target: string) => ({ t: 'Link', c: [['', [], []], inlines, [target, '']] });
const autolink = (text: string) => link([str(text)], text);

async function run() {
  const escaped = escapeMd(URL, true);
  assert.notEqual(escaped, URL, 'the report escapes the address');
  for (const format of ['pdf', 'docx', 'odt'] as const) {
    const [paragraph] = await written([{ t: 'Para', c: [
      autolink(escaped),
      // Inside another link, as its text; without a scheme; before a closing mark left outside.
      link([autolink(escaped)], URL),
      link([str('www.host.example/a\\_b')], 'http://www.host.example/a\\_b'),
      autolink('https://host.example/end\\'), str('*'),
      // What the person typed as a reference stays one, and a link of its own text is not read again.
      autolink(escapeMd('https://host.example/?q=&amp;', true)),
      link([str('a\\b &amp; c')], 'https://host.example/a%5Cb'),
      { t: 'Code', c: [['', [], []], escaped] },
    ] }], format);
    assert.deepEqual(paragraph.c, [
      autolink(URL),
      link([autolink(URL)], URL),
      link([str('www.host.example/a_b')], 'http://www.host.example/a_b'),
      autolink('https://host.example/end'), str('*'),
      autolink('https://host.example/?q=&amp;'),
      link([str('a\\b &amp; c')], 'https://host.example/a%5Cb'),
      { t: 'Code', c: [['', [], []], escaped] },
    ], format);
  }
  console.log('document-export-bare-urls.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
