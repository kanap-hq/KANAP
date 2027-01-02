import * as assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { DocumentExportService } from '../document-export.service';

// Typst reads again the mark that opens the text of a table cell or of a list item: a German date
// (`3. Dez. 2026`) became a numbered list. The PDF puts an empty content before such a mark; the other
// formats, a list of the document and a mark inside a text are left as they are.
// The two Pandoc calls are replaced: the first answers with the tree, the second keeps what it receives.

async function written(blocks: unknown[], format: 'pdf' | 'docx'): Promise<any[]> {
  const service = new DocumentExportService();
  let received: any[] = [];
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
const space = { t: 'Space' };
const plain = (...inlines: unknown[]) => ({ t: 'Plain', c: inlines });
const guard = { t: 'RawInline', c: ['typst', '#[]'] };

async function run() {
  for (const mark of ['3.', '12.', '-', '+', '=', '==', '/']) {
    const cell = plain(str(mark), space, str('Dez.'), space, str(mark), { t: 'LineBreak' }, str(mark), space, str('x'));
    assert.deepEqual(await written([cell], 'pdf'), [plain(guard, str(mark), space, str('Dez.'), space, str(mark), { t: 'LineBreak' }, guard, str(mark), space, str('x'))], mark);
    assert.deepEqual(await written([cell], 'docx'), [cell], `${mark}: Word`);
  }
  const list = { t: 'OrderedList', c: [[1, { t: 'Decimal' }, { t: 'Period' }], [[plain(str('First'))], [plain(str('3.5'), space, str('-x'))]]] };
  assert.deepEqual(await written([list], 'pdf'), [list], 'a list of the document');
  console.log('document-export-leading-marks.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
