import type {
  ConnectionTypeOption,
  DomainOption,
  ItOpsEnumOption,
  ItOpsSettings,
  SubnetOption,
} from '../../../services/itOpsSettings';

export const makeLocalId = (prefix: string) =>
  `${prefix}-${Math.random().toString(36).slice(2, 9)}-${Date.now().toString(36)}`;

/** The rows with a local id each, for the editors; the same array when every row has one. */
export const withLocalIds = <T extends { localId?: string }>(list: T[], prefix: string): (T & { localId: string })[] => {
  const allHaveIds = list.every((row) => row.localId);
  if (allHaveIds) return list as (T & { localId: string })[];
  return list.map((row) => (row.localId ? row : { ...(row as any), localId: makeLocalId(prefix) }));
};

/** The rows as the server takes them: without their local ids. */
export const stripLocalIds = <T extends { localId?: string }>(list: T[]): Omit<T, 'localId'>[] =>
  list.map(({ localId, ...rest }) => rest as Omit<T, 'localId'>);

/**
 * The lists of the IT landscape settings page, as the page edits them: in the order they are
 * stored (no sort), each row with a local id for the editors. The page saves one list at a time;
 * only the list sent is reconciled with the server's answer.
 */

export type EnumListId =
  | 'adminZones'
  | 'applicationCategories'
  | 'dataClasses'
  | 'networkSegments'
  | 'entities'
  | 'serverKinds'
  | 'serverProviders'
  | 'serverRoles'
  | 'hostingTypes'
  | 'lifecycleStates'
  | 'interfaceProtocols'
  | 'interfaceTypes'
  | 'interfaceDataCategories'
  | 'interfaceTriggerTypes'
  | 'interfacePatterns'
  | 'interfaceFormats'
  | 'interfaceAuthModes'
  | 'ipAddressTypes'
  | 'accessMethods'
  | 'incidentCategories'
  | 'technologyFamilies'
  | 'businessCriticalityLevels'
  | 'cyberCriticalityLevels'
  | 'recoveryWaves';

export type ListId = EnumListId | 'connectionTypes' | 'subnets' | 'domains';

export const enumListIds: EnumListId[] = [
  'adminZones', 'applicationCategories', 'dataClasses', 'networkSegments', 'entities', 'serverKinds',
  'serverProviders', 'serverRoles', 'hostingTypes', 'lifecycleStates', 'interfaceProtocols',
  'interfaceTypes', 'interfaceDataCategories', 'interfaceTriggerTypes', 'interfacePatterns', 'interfaceFormats',
  'interfaceAuthModes', 'ipAddressTypes', 'accessMethods', 'incidentCategories', 'technologyFamilies',
  'businessCriticalityLevels', 'cyberCriticalityLevels', 'recoveryWaves',
];

/** Every list of the page. */
export const allListIds: ListId[] = [...enumListIds, 'connectionTypes', 'subnets', 'domains'];

/** The four catalogs of the classification, in their business order. */
export const classificationListIds = ['businessCriticalityLevels', 'cyberCriticalityLevels', 'dataClasses', 'recoveryWaves'] as const satisfies readonly EnumListId[];

const emptyEnums = enumListIds.reduce((acc, id) => ({ ...acc, [id]: [] }), {} as Record<EnumListId, ItOpsEnumOption[]>);

export type SettingsState = {
  enums: Record<EnumListId, ItOpsEnumOption[]>;
  connectionTypes: ConnectionTypeOption[];
  subnets: SubnetOption[];
  domains: DomainOption[];
  /** The settings as stored: the last answer of the server. */
  baseline: ItOpsSettings | null;
  /** Lists whose rows differ from the stored ones. */
  dirty: Partial<Record<ListId, boolean>>;
  /** By list, the local id of the row shown for each stored row, in the stored order (null: none). */
  storedIds: Partial<Record<ListId, Array<string | null>>>;
};

export const initialState: SettingsState = {
  enums: emptyEnums,
  connectionTypes: [],
  subnets: [],
  domains: [],
  baseline: null,
  dirty: {},
  storedIds: {},
};

export type Action =
  | { type: 'hydrate'; payload: ItOpsSettings }
  | { type: 'setList'; id: ListId; items: any[] }
  /** A refused save: the list shows its stored rows again. */
  | { type: 'revertList'; id: ListId }
  /**
   * A refused save of `sent` (the rows sent, with their local ids): each cell that still shows what
   * was sent shows its stored value again, a cell changed since keeps it (see `afterRefusal`).
   */
  | { type: 'refused'; id: ListId; sent: any[] }
  /** `sent`: the rows sent, with their local ids, in the order sent. */
  | { type: 'saved'; id: ListId; sent: any[]; saved: ItOpsSettings };

const idPrefix: Partial<Record<ListId, string>> = { connectionTypes: 'ct', subnets: 'subnet', domains: 'domain' };

function storedRows(settings: ItOpsSettings | null, id: ListId): any[] {
  return ((settings as any)?.[id] as any[] | undefined) || [];
}

function withRows(state: SettingsState, id: ListId, rows: any[]): SettingsState {
  if (id === 'connectionTypes') return { ...state, connectionTypes: rows };
  if (id === 'subnets') return { ...state, subnets: rows };
  if (id === 'domains') return { ...state, domains: rows };
  return { ...state, enums: { ...state.enums, [id]: rows } };
}

export function listRows(state: SettingsState, id: ListId): any[] {
  if (id === 'connectionTypes') return state.connectionTypes;
  if (id === 'subnets') return state.subnets;
  if (id === 'domains') return state.domains;
  return state.enums[id as EnumListId] || [];
}

/** What a person types in a row (selects and boxes keep their defaults). A new row with none of it is blank. */
const TYPED_FIELDS = ['label', 'cidr', 'typicalPorts', 'description', 'admin_group', 'dns_suffix', 'forest', 'vlan_number', 'account_count', 'machine_count', 'maxMtdMinutes'];

/** A row added and left empty: never sent, and gone once the page is left. */
export function isBlankRow(id: ListId, row: any): boolean {
  const fields = id === 'connectionTypes' ? [...TYPED_FIELDS, 'category'] : TYPED_FIELDS;
  return !row.code && fields.every((key) => row[key] === undefined || row[key] === null || String(row[key]).trim() === '');
}

/** The rows a save of the list sends: all but the blank ones. */
export function sendableRows(state: SettingsState, id: ListId): any[] {
  return listRows(state, id).filter((row) => !isBlankRow(id, row));
}

/** The rows, blank ones aside, are those stored. */
export function sameAsStored(state: SettingsState, id: ListId, rows: any[]): boolean {
  return rowsKey(rows) === rowsKey(storedRows(state.baseline, id));
}

/** A list's rows as one text, whatever the order of their keys: what the server holds or is asked for. */
export function rowsKey(rows: any[]): string {
  return cell(stripLocalIds(rows));
}

/**
 * The stored rows of a list and their local ids: new ones, or (`keepIds`) those the rows shown for
 * them already had, so that a row shown again is the same row.
 */
function storedWithIds(state: SettingsState, id: ListId, keepIds = false): SettingsState {
  const ids = keepIds ? state.storedIds[id] ?? [] : [];
  const prefix = idPrefix[id] ?? id;
  const rows = storedRows(state.baseline, id).map((row, index) => ({ ...row, localId: ids[index] ?? makeLocalId(prefix) }));
  return { ...withRows(state, id, rows), storedIds: { ...state.storedIds, [id]: rows.map((row) => row.localId) } };
}

// A value as text, its keys in a fixed order: two rows that hold the same values read the same,
// whatever order their keys were written in.
const ordered = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(ordered);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, ordered((value as Record<string, unknown>)[key])]));
};
const cell = (value: unknown) => JSON.stringify(ordered(value));
const rowText = (row: any) => cell(stripLocalIds([row])[0]);

/** Two lists show the same rows: the same rows (local ids), in the same order, with the same values. */
export function sameRows(one: any[], other: any[]): boolean {
  return one.length === other.length && one.every((row, index) => row.localId === other[index].localId && rowText(row) === rowText(other[index]));
}

/**
 * The rows after a refused save, cell by cell: a cell that still shows what was sent shows its
 * stored value again; a cell changed since keeps it. A row the refused save added goes, unless it
 * changed since; a row it removed comes back where it was stored; a row added or removed since
 * stays so. Rows are matched by their local id.
 */
function afterRefusal(state: SettingsState, id: ListId, sent: any[]): any[] {
  const stored = storedRows(state.baseline, id);
  const ids = state.storedIds[id] ?? [];
  const storedOf = new Map<string, any>();
  ids.forEach((localId, index) => { if (localId) storedOf.set(localId, stored[index]); });
  const sentOf = new Map(sent.map((row) => [row.localId, row]));
  const rows: any[] = [];
  for (const row of listRows(state, id)) {
    const asSent = sentOf.get(row.localId);
    const before = storedOf.get(row.localId);
    if (!asSent) rows.push(row);
    else if (!before) {
      if (rowText(row) !== rowText(asSent)) rows.push(row);
    } else {
      // The stored row's keys first, in their order: a row with every cell back is the stored one.
      const next: any = {};
      for (const key of new Set([...Object.keys(before), ...Object.keys(row)])) {
        if (key === 'localId') continue;
        const value = key === 'translations'
          ? translationsAfterRefusal(before, row, asSent)
          : cell(row[key]) === cell(asSent[key]) ? before[key] : row[key];
        if (value !== undefined) next[key] = value;
      }
      rows.push({ ...next, localId: row.localId });
    }
  }
  const shown = new Set(rows.map((row) => row.localId));
  ids.forEach((localId, index) => {
    if (localId && !shown.has(localId) && !sentOf.has(localId)) rows.splice(Math.min(index, rows.length), 0, { ...stored[index], localId });
  });
  // The order sent, when the list was not ordered again since, is refused with the rest: the stored
  // rows take their stored order back, in the places stored rows hold; the other rows stay put.
  const stillSent = rows.filter((row) => sentOf.has(row.localId)).map((row) => row.localId);
  const sentShown = sent.filter((row) => shown.has(row.localId)).map((row) => row.localId);
  if (stillSent.join('\n') !== sentShown.join('\n')) return rows;
  const storedIndex = new Map(ids.map((localId, index) => [localId, index]));
  const storedInOrder = rows.filter((row) => storedIndex.has(row.localId))
    .sort((one, other) => (storedIndex.get(one.localId) as number) - (storedIndex.get(other.localId) as number));
  return rows.map((row) => (storedIndex.has(row.localId) ? storedInOrder.shift() : row));
}

/** The texts a row translates (`translations`, by language). */
const TRANSLATED_COLUMNS = ['label', 'description'];

/** What a key of a row holds for a column: of `translations`, the translations of that column's text. */
function cellValue(row: any, key: string, column: string): string {
  if (key !== 'translations') return cell(row?.[key]);
  const texts = Object.entries((row?.translations ?? {}) as Record<string, Record<string, unknown>>)
    .map(([language, own]) => [language, own?.[column]])
    .filter(([, text]) => text !== undefined);
  return cell(Object.fromEntries(texts));
}

/**
 * The translations of a row after a refused save, text by text: the translation of a text that still
 * shows what was sent is the stored one again; that of a text changed since stays as shown.
 */
function translationsAfterRefusal(before: any, shown: any, sent: any): Record<string, Record<string, unknown>> | undefined {
  const result: Record<string, Record<string, unknown>> = {};
  for (const column of TRANSLATED_COLUMNS) {
    const from = cellValue(shown, 'translations', column) === cellValue(sent, 'translations', column) ? before : shown;
    for (const [language, own] of Object.entries((from?.translations ?? {}) as Record<string, Record<string, unknown>>)) {
      if (own?.[column] !== undefined) result[language] = { ...result[language], [column]: own[column] };
    }
  }
  return Object.keys(result).length ? result : undefined;
}

/** A cell (its keys, of one column) holds something else in `after` than in `before`. */
export function cellChanged(before: any, after: any, keys: string[], column: string): boolean {
  return keys.some((key) => cellValue(after, key, column) !== cellValue(before, key, column));
}

/**
 * The cells a refused save of `sent` changed and that still show what was sent: those a refusal
 * puts back (`refused`), by row (local id), key and column. A translation is of the column of the
 * text it translates. Rows added or removed by the save have none.
 */
export function refusedCells(state: SettingsState, id: ListId, sent: any[]): Array<{ localId: string; key: string; column: string }> {
  const stored = storedRows(state.baseline, id);
  const storedOf = new Map<string, any>();
  (state.storedIds[id] ?? []).forEach((localId, index) => { if (localId) storedOf.set(localId, stored[index]); });
  const shownOf = new Map(listRows(state, id).map((row) => [row.localId, row]));
  const cells: Array<{ localId: string; key: string; column: string }> = [];
  for (const asSent of sent) {
    const before = storedOf.get(asSent.localId);
    const shown = shownOf.get(asSent.localId);
    if (!before || !shown) continue;
    for (const key of new Set([...Object.keys(before), ...Object.keys(asSent)])) {
      if (key === 'localId') continue;
      for (const column of key === 'translations' ? TRANSLATED_COLUMNS : [key]) {
        if (cellValue(asSent, key, column) === cellValue(before, key, column) || cellChanged(asSent, shown, [key], column)) continue;
        cells.push({ localId: asSent.localId, key, column });
      }
    }
  }
  return cells;
}

function withDirty(state: SettingsState, id: ListId, rows: any[]): SettingsState {
  const kept = rows.filter((row) => !isBlankRow(id, row));
  const dirty = rows.length !== kept.length || !sameAsStored(state, id, kept);
  return { ...withRows(state, id, rows), dirty: { ...state.dirty, [id]: dirty } };
}

export function reducer(state: SettingsState, action: Action): SettingsState {
  switch (action.type) {
    case 'hydrate': {
      let next: SettingsState = { ...state, baseline: action.payload, dirty: {} };
      // A list stored as before keeps its rows' local ids (a refused cell stays marked).
      for (const id of allListIds) next = storedWithIds(next, id, cell(storedRows(state.baseline, id)) === cell(storedRows(action.payload, id)));
      return next;
    }
    case 'setList': {
      const kept = action.items.filter((row) => !isBlankRow(action.id, row));
      const dirty = action.items.length !== kept.length || !sameAsStored(state, action.id, kept);
      return { ...withRows(state, action.id, action.items), dirty: { ...state.dirty, [action.id]: dirty } };
    }
    case 'revertList': {
      if (!state.baseline) return state;
      const next = storedWithIds(state, action.id, true);
      return { ...next, dirty: { ...state.dirty, [action.id]: false } };
    }
    case 'refused': {
      if (!state.baseline) return state;
      // Nothing changed since the save was sent, no row added since: the stored list, as it is stored.
      const shown = listRows(state, action.id);
      if (sameRows(shown, action.sent)) {
        return reducer(state, { type: 'revertList', id: action.id });
      }
      return withDirty(state, action.id, afterRefusal(state, action.id, action.sent));
    }
    case 'saved': {
      // A row sent is matched to the saved one by its code; a new row by the name it was sent with,
      // among the values the server coded (a subnet by its place: subnets keep the order sent). A row
      // changed since the send keeps its edits and only learns its code.
      const savedList = storedRows(action.saved, action.id);
      const sentCodes = new Set(action.sent.map((row) => row.code).filter(Boolean));
      const coded = savedList.filter((row) => !row.code || !sentCodes.has(row.code));
      const taken = new Set<any>();
      const matchOf = (sent: any, index: number) => {
        if (action.id === 'subnets') return savedList[index];
        if (sent.code) return savedList.find((row) => row.code === sent.code);
        const name = String(sent.label ?? '').trim();
        const match = coded.find((row) => !taken.has(row) && row.label === name) ?? coded.find((row) => !taken.has(row));
        if (match) taken.add(match);
        return match;
      };
      const sentIndex = new Map(action.sent.map((row, index) => [row.localId, index]));
      const strip = (row: any) => JSON.stringify(stripLocalIds([row])[0]);
      // The row shown for each saved row: its local id is the stored row's.
      const shownFor = new Map<any, string>();
      const rows = listRows(state, action.id).map((row) => {
        const index = sentIndex.get(row.localId);
        if (index === undefined) return row;
        const sent = action.sent[index];
        const saved = matchOf(sent, index);
        if (!saved) return row;
        shownFor.set(saved, row.localId);
        if (strip(row) === strip(sent)) return { ...saved, localId: row.localId };
        return row.code || action.id === 'subnets' ? row : { ...row, code: saved.code };
      });
      const storedIds = { ...state.storedIds, [action.id]: savedList.map((row) => shownFor.get(row) ?? null) };
      const next = { ...withRows(state, action.id, rows), baseline: action.saved, storedIds };
      const kept = rows.filter((row) => !isBlankRow(action.id, row));
      return { ...next, dirty: { ...state.dirty, [action.id]: kept.length !== rows.length || !sameAsStored(next, action.id, kept) } };
    }
    default:
      return state;
  }
}
