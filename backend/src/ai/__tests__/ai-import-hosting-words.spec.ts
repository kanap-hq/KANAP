import * as assert from 'node:assert/strict';
import type { ImportNameMatch, ImportRefusedProposal } from '../../common/name-matching';
import { readTableAttachment, TABLE_ATTACHMENT_KIND } from '../attachments/table-attachment';
import type { AiImportRunDto } from '../ai.types';
import { columnReader } from '../import/ai-import-convert';
import { buildImportMapping } from '../import/ai-import-mapping';
import { AiImportMappingService } from '../import/ai-import-mapping.service';
import { AI_IMPORT_TARGETS, type ImportCardChoice } from '../import/ai-import-targets';
import { DEFAULT_HOSTING_TYPES } from '../../it-ops-settings/it-ops-settings.service';

// Lot I3 of 26.11.9, fixes D (T-I3f): in English, Kad converted "Cloud" to "Container" in the servers'
// type column, saying so, against its instructions. A hosting word (a hosting type of the catalog, by
// code, name or a shipped name in any language, or a hosting category: on site, cloud) is never
// converted by the model's values in that column: the column's reader keeps it as written.
// D31 of 26.11.9 (option A): the model's values for a hosting word are proposals, as for a record's
// name: the file keeps the person's text, and the import takes the proposal only when it names a type
// of the catalog, listed on the card and undoable. The column's own reading is unchanged.

const SETTINGS = {
  serverKinds: [
    { code: 'physical_server', label: 'Physical Server' },
    { code: 'virtual_machine', label: 'Virtual Machine' },
    { code: 'container', label: 'Container' },
    { code: 'saas', label: 'SaaS' },
  ],
  hostingTypes: [...DEFAULT_HOSTING_TYPES, { code: 'ovh', label: 'OVH Cloud', category: 'cloud' }],
};

/** The servers file: a hosting word in the type column, then values the column reads itself. */
const SERVER_CELLS = ['Cloud', 'Cloud privé', 'Sur site', 'on-prem', 'Public cloud', 'OVH Cloud', 'local', 'VM', 'Conteneur', 'SaaS'];

async function testHostingWordsStayAsWritten() {
  const mapping = new AiImportMappingService({} as any, { getSettings: async () => SETTINGS } as any, {} as any, {} as any);
  const { columns } = await mapping.templateColumns({ tenantId: 't1', manager: {} } as any, AI_IMPORT_TARGETS.assets, 'en');
  const grid = await readTableAttachment(Buffer.from(['Name;Type', ...SERVER_CELLS.map((cell, index) => `srv${index + 1};${cell}`)].join('\n'), 'utf8'));
  const values = {
    Cloud: 'container', 'Cloud privé': 'virtual_machine', 'Sur site': 'physical_server', 'on-prem': 'physical_server',
    'Public cloud': 'container', 'OVH Cloud': 'virtual_machine', local: 'physical_server', VM: 'virtual_machine', SaaS: 'container',
  };
  const { file, preview } = buildImportMapping(grid, columns, {
    importKey: 'assets', filename: 'srv.csv', assumptions: [], columns: [
      { column: 'name', source: 1, confidence: 'high' },
      { column: 'kind', source: 2, confidence: 'medium', values },
    ],
  }, 'en');
  const kinds = file.rows.map((row) => row[file.columns.findIndex((column) => column.column === 'kind')]);
  assert.deepEqual(kinds, [
    'Cloud', 'Cloud privé', 'Sur site', 'on-prem', 'Public cloud', 'OVH Cloud', 'local',
    'virtual_machine', 'container',
    // A catalog type that is also a hosting type keeps its own reading.
    'saas',
  ]);
  // Only the hosting words are proposals; the other values convert as in any catalog column.
  assert.deepEqual(file.proposals, {
    kind: {
      Cloud: 'container', 'Cloud privé': 'virtual_machine', 'Sur site': 'physical_server', 'on-prem': 'physical_server',
      'Public cloud': 'container', 'OVH Cloud': 'virtual_machine', local: 'physical_server', SaaS: 'container',
    },
  });
  const kind = preview.columns.find((column) => column.column === 'kind');
  assert.equal(kind?.unread, 0, 'a hosting word with a proposal is left to the check, which lists it or refuses it');

  // Without a proposal, a hosting word is a value the column does not read.
  const bareCard = buildImportMapping(grid, columns, {
    importKey: 'assets', filename: 'srv.csv', assumptions: [], columns: [
      { column: 'name', source: 1, confidence: 'high' },
      { column: 'kind', source: 2, confidence: 'medium', values: { VM: 'virtual_machine', Cloud: '' } },
    ],
  }, 'en');
  assert.equal(bareCard.file.proposals, undefined);
  assert.equal(bareCard.preview.columns.find((column) => column.column === 'kind')?.unread, 7);

  // The column's reader alone (the value map) never converts a hosting word, whatever the map says.
  const kindColumn = columns.find((column) => column.column === 'kind')!;
  const cloud = { kind: 'text' as const, value: 'Cloud' };
  const reader = columnReader(kindColumn, [cloud], { values: { Cloud: 'virtual_machine' } }, 'en');
  assert.deepEqual(reader.read(cloud), { status: 'unread', raw: 'Cloud' });

  // What Kad reads: the type comes from the person, asked first; the hosting from the site.
  const about = AI_IMPORT_TARGETS.assets.about;
  assert.match(about, /ask the person which type/);
  assert.match(about, /location_reference, LOC-n/);
  assert.match(about, /only once the person has named the type/);
  assert.match(about, /never say that a value is read as a type/);
  const specs = await AI_IMPORT_TARGETS.assets.columns({} as any);
  assert.match(specs.find((spec) => spec.column === 'kind')?.hint ?? '', /only to the type the person named/);

  // Another column of the servers, and the type column of a workspace without hosting types, read the values as before.
  const bare = new AiImportMappingService({} as any, { getSettings: async () => ({ serverKinds: SETTINGS.serverKinds }) } as any, {} as any, {} as any);
  const plain = await bare.templateColumns({ tenantId: 't1', manager: {} } as any, AI_IMPORT_TARGETS.assets, 'en');
  const one = await readTableAttachment(Buffer.from(['Name;Type', 'srv1;VM'].join('\n'), 'utf8'));
  const read = buildImportMapping(one, plain.columns, {
    importKey: 'assets', filename: 'srv.csv', assumptions: [], columns: [
      { column: 'name', source: 1, confidence: 'high' },
      { column: 'kind', source: 2, confidence: 'high', values: { VM: 'virtual_machine' } },
    ],
  }, 'en');
  assert.deepEqual(read.file.rows, [['srv1', 'virtual_machine']]);
  console.log('  a hosting word in the servers\' type column: a proposal of Kad, never converted by the value map: OK');
}

// The same servers file, as the card prepares it: the check matches "Cloud" to a type, and the first
// rows show that type by the name the screens use. A proposal the check refused, or a match the person
// undid, is not among the matches, and the cell keeps the file's word.
const SERVER_FILE = ['Name;Type', ...SERVER_CELLS.map((cell, index) => `srv${index + 1};${cell}`)].join('\n');
const KIND_VALUES = {
  Cloud: 'virtual_machine', 'Cloud privé': 'virtual_machine', 'Sur site': 'physical_server', 'on-prem': 'physical_server',
  'Public cloud': 'container', 'OVH Cloud': 'virtual_machine', local: 'physical_server', VM: 'virtual_machine', SaaS: 'container',
};
const FILE_ID = '11111111-1111-4111-8111-111111111111';

function kindMatch(target: string): ImportNameMatch {
  return {
    column: 'kind', name: null, value: 'Cloud', target, code: 'virtual_machine', ref: null,
    origin: 'model', reason: 'model', lines: [2], count: 1, undoable: true,
  };
}

function rowsReport(extra: {
  matches?: ImportNameMatch[];
  matchesTotal?: number;
  refusedProposals?: ImportRefusedProposal[];
  undone?: Array<{ column: string; value: string }>;
} = {}): AiImportRunDto['report'] {
  return { kind: 'rows', errors: [], warnings: [], ...extra };
}

/** The card of `csv`, with the check's report stubbed: the sample is built from the file, then adjusted from the matches. */
function cardOf(csv: string, report: AiImportRunDto['report']) {
  const attachments = {
    assertAndLoadAttachments: async (ids: string[]) => ids.map((id) => ({ id, kind: TABLE_ATTACHMENT_KIND, original_filename: 'srv.csv' })),
    loadAttachmentBuffer: async () => ({ buffer: Buffer.from(csv, 'utf8') }),
  };
  const runner = {
    run: async () => ({
      ok: true, dry_run: true, total: 1, inserted: 1, updated: 0, unchanged: 0, skipped: 0,
      error_count: 0, warning_count: 0, issues: [], report,
    }),
  };
  const mapping = new AiImportMappingService(
    attachments as any,
    { getSettings: async () => SETTINGS } as any,
    { readableResources: async () => new Set<string>() } as any,
    runner as any,
  );
  const context = { tenantId: 't1', userId: 'u1', conversationId: 'conv-1', manager: {} } as any;
  return { mapping, context };
}

async function kindCells(report: AiImportRunDto['report'], language: 'en' | 'fr' = 'en', choices?: ImportCardChoice[]) {
  const { mapping, context } = cardOf(SERVER_FILE, report);
  const prepared = await mapping.prepareMapping(context, {
    attachment_id: FILE_ID, entity_type: 'assets', choices,
    columns: [
      { column: 'name', source: 1, confidence: 'high' },
      { column: 'kind', source: 2, confidence: 'medium', values: KIND_VALUES },
    ],
  }, language);
  const index = prepared.mapping.sample.columns.indexOf('kind');
  // The first rows the card shows. The later rows of the file are past them.
  return prepared.mapping.sample.rows.map((row) => row[index]);
}

async function testFirstRowsShowTheMatchedType() {
  const fileWords = ['Cloud', 'Cloud privé', 'Sur site', 'on-prem', 'Public cloud'];
  assert.deepEqual(await kindCells(rowsReport({ matches: [kindMatch('Virtual machine')], matchesTotal: 1 })),
    ['Virtual machine', ...fileWords.slice(1)]);
  // The name the screens use in French, which the match carries: not the code the file stores.
  assert.deepEqual(await kindCells(rowsReport({ matches: [kindMatch('Machine virtuelle')], matchesTotal: 1 }), 'fr'),
    ['Machine virtuelle', ...fileWords.slice(1)]);
  const refused: ImportRefusedProposal = {
    column: 'kind', name: null, value: 'Cloud', target: 'Nuage', reason: 'missing', lines: [2], count: 1,
  };
  assert.deepEqual(await kindCells(rowsReport({ refusedProposals: [refused] })), fileWords, 'a refused proposal keeps the file\'s word');
  assert.deepEqual(
    await kindCells(rowsReport({ undone: [{ column: 'kind', value: 'Cloud' }] }), 'en', [{ kind: 'unmatch', column: 'kind', value: 'Cloud' }]),
    fileWords,
    'a match the person undid keeps the file\'s word',
  );
  console.log('  first rows: a matched type by its name, a refused or undone one as the file writes it: OK');
}

// A cell of several names (a server's clusters): each name the check matched shows the record's name.
async function testFirstRowsShowAMatchedNameInAList() {
  const { mapping, context } = cardOf(
    ['Name;Clusters', 'srv1;Alpha, Beta', 'srv2;Alpha'].join('\n'),
    rowsReport({
      matches: [{
        column: 'cluster', name: null, value: 'Alpha', target: 'Alpha One', ref: null,
        origin: 'model', reason: 'model', lines: [2, 3], count: 2, undoable: true,
      }],
      matchesTotal: 1,
    }),
  );
  const prepared = await mapping.prepareMapping(context, {
    attachment_id: FILE_ID, entity_type: 'assets',
    columns: [
      { column: 'name', source: 1, confidence: 'high' },
      { column: 'cluster', source: 2, confidence: 'high' },
    ],
  }, 'en');
  const index = prepared.mapping.sample.columns.indexOf('cluster');
  assert.deepEqual(prepared.mapping.sample.rows.map((row) => row[index]), ['Alpha One, Beta', 'Alpha One']);
  console.log('  first rows: each matched name of a list cell: OK');
}

// First hour of 26.12.4: the person said "virtual machines" of two servers, and Kad gave that type to
// every row, the physical server included, though the file has a "Type" column.
async function testOneTypeForEveryRowNeverReplacesTheFilesColumn() {
  const mapping = new AiImportMappingService({} as any, { getSettings: async () => SETTINGS } as any, {} as any, {} as any);
  const { columns } = await mapping.templateColumns({ tenantId: 't1', manager: {} } as any, AI_IMPORT_TARGETS.assets, 'fr');
  const prepare = async (header: string, cells: string[], kind: object, extra: { others?: object[]; leftAside?: string[] } = {}) => {
    const grid = await readTableAttachment(Buffer.from([`Serveur;${header}`, ...cells.map((cell, index) => `srv${index + 1};${cell}`)].join('\n'), 'utf8'));
    const { file } = buildImportMapping(grid, columns, {
      importKey: 'assets', filename: 'srv.csv', assumptions: [], leftAside: extra.leftAside,
      columns: [{ column: 'name', source: 1, confidence: 'high' }, { column: 'kind', confidence: 'high', ...kind }, ...(extra.others ?? [])] as any,
    }, 'fr');
    return file.rows.map((row) => row[file.columns.findIndex((column) => column.column === 'kind')]);
  };
  const cells = ['Virtuel', 'Physique', 'Cloud'];
  const everyRow = { value: 'Machine virtuelle' };
  for (const header of ['Type', 'TYPE', 'kind', "Type d'actif", 'Type d’actif', 'Asset type', 'Typ', 'Type de serveur']) {
    await assert.rejects(prepare(header, cells, everyRow), (error: Error) => {
      assert.match(error.message, /Column 2 of the file/, header);
      assert.match(error.message, /Map kind with source 2, and say in values/);
      return true;
    }, header);
  }
  await assert.rejects(prepare('Type', ['Virtuel', ''], everyRow), /since some of its cells are blank, name the column in left_aside instead/);
  // The answer about the "Cloud" rows, and one type the person wants for every row: both through `values`.
  assert.deepEqual(await prepare('Type', cells, { source: 2, values: { Virtuel: 'virtual_machine', Physique: 'physical_server', Cloud: 'virtual_machine' } }),
    ['virtual_machine', 'physical_server', 'Cloud'], 'the hosting word is a proposal the check matches');
  assert.deepEqual(await prepare('Type', ['Virtuel', 'Physique'], { source: 2, values: { Virtuel: 'virtual_machine', Physique: 'virtual_machine' } }),
    ['virtual_machine', 'virtual_machine']);
  // Nothing to replace: no such column, a blank one, one read elsewhere, one the person asked to leave out.
  const all = ['virtual_machine', 'virtual_machine', 'virtual_machine'];
  assert.deepEqual(await prepare('Type de site', cells, everyRow), all);
  assert.deepEqual(await prepare('Type', ['', '', ''], everyRow), all);
  assert.deepEqual(await prepare('Type', cells, everyRow, { others: [{ column: 'notes', source: 2, confidence: 'low' }] }), all);
  assert.deepEqual(await prepare('Type', cells, everyRow, { leftAside: ['type'] }), all);
  console.log('  one type for every row never replaces the type the file gives row by row: OK');
}

(async () => {
  await testHostingWordsStayAsWritten();
  await testOneTypeForEveryRowNeverReplacesTheFilesColumn();
  await testFirstRowsShowTheMatchedType();
  await testFirstRowsShowAMatchedNameInAList();
  console.log('ai-import-hosting-words.spec: ok');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
