import React from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  EnumEditor,
  graphTierColumn,
  hostingCategoryColumn,
  nameColumn,
  physicalColumn,
  retiredColumn,
  shownCatalogName,
  SettingsGroup,
  SettingsPage,
  SettingsSection,
  useRequestedValues,
  useSettingsAutosave,
  SETTINGS_NOTHING_SAVED,
} from '../../../components/settings';
import type { EnumEditorColumn, EnumEditorProps, EnumEditorRowIdentity, EnumEditorRowIssue, EnumItem } from '../../../components/settings';
import { catalogEditorIssues } from '../../../components/settings/catalogValidation';
import { useCatalogLocale } from '../../../hooks/useLocalizedTaskTypes';
import { catalogDefaults } from '../../../utils/itOpsSettingsLocalization';
import { localizeCatalogList } from '../../../utils/catalogLocalization';
import type { CatalogLocale, DomainOption, SubnetOption } from '../../../services/itOpsSettings';
import type { TFunction } from 'i18next';
import { useKanapDialogs } from '../../../components/design';
import { SettingsHistoryButton } from '../../../components/history/SettingsHistoryButton';
import { useNotify } from '../../../components/notify/NotifyProvider';
import { useAuth } from '../../../auth/AuthContext';
import useItOpsSettings from '../../../hooks/useItOpsSettings';
import { useLocationOptions } from '../../../hooks/useLocationOptions';
import { autosaveErrorMessage, isTransientSaveFailure, type AutosaveStatus } from '../../../hooks/useAutosave';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { visuallyHiddenSx } from '../../../components/design/FieldLabel';
import { resetItOpsSettingsToDefaults, updateItOpsSettings, type ItOpsSettings } from '../../../services/itOpsSettings';
import DomainTrustsDialog from '../components/DomainTrustsDialog';
import { adminZoneColumns, connectionTypeColumns, domainColumns, levelColumns, subnetColumns } from './listColumns';
import { levelIssues, subnetIssues, type ListIssue } from './listRules';
import {
  classificationListIds,
  enumListIds,
  initialState,
  isBlankRow,
  listRows,
  reducer,
  refusedCells,
  cellChanged,
  sameRows,
  rowsKey,
  sameAsStored,
  sendableRows,
  stripLocalIds,
  withLocalIds,
  type Action,
  type ListId,
  type SettingsState,
} from './listsState';

/** The lists that have names, as `catalogDefaults` knows them. */
type CatalogList = Parameters<typeof catalogDefaults>[0];

type GroupId = 'classification' | 'locations' | 'serversConnections' | 'appsInterfaces' | 'incidents';

const listGroupIds: GroupId[] = ['classification', 'locations', 'serversConnections', 'appsInterfaces', 'incidents'];

type SectionKind = 'enum' | 'hosting' | 'serverKind' | 'serverRole' | 'entity' | 'adminZone' | 'connectionType' | 'domain' | 'subnet' | 'level';

// Titles, descriptions and usage hints live in it:pages.settings.lists.<id>.
type SectionConfig = {
  id: ListId;
  group: GroupId;
  lockedCodes?: string[];
  kind?: SectionKind;
};

/** Name-field example for each catalog. Lists with columns of their own set theirs in `listColumns`. */
const nameExampleKey: Partial<Record<ListId, string>> = {
  accessMethods: 'accessMethodName',
  applicationCategories: 'applicationCategoryName',
  entities: 'entityName',
  hostingTypes: 'hostingTypeName',
  incidentCategories: 'incidentCategoryName',
  interfaceAuthModes: 'interfaceAuthModeName',
  interfaceDataCategories: 'interfaceDataCategoryName',
  interfaceFormats: 'interfaceFormatName',
  interfacePatterns: 'interfacePatternName',
  interfaceProtocols: 'interfaceProtocolName',
  interfaceTriggerTypes: 'interfaceTriggerTypeName',
  ipAddressTypes: 'ipAddressTypeName',
  lifecycleStates: 'lifecycleStateName',
  networkSegments: 'networkSegmentName',
  serverKinds: 'assetKindName',
  serverProviders: 'serverProviderName',
  serverRoles: 'serverRoleName',
  technologyFamilies: 'technologyFamilyName',
  businessCriticalityLevels: 'businessCriticalityName',
  cyberCriticalityLevels: 'cyberCriticalityName',
  dataClasses: 'dataClassName',
  recoveryWaves: 'recoveryWaveName',
};

const sections: SectionConfig[] = [
  // The classification keeps its business order: severity, then restoration.
  ...classificationListIds.map((id): SectionConfig => ({ id, group: 'classification', kind: 'level' })),
  { id: 'adminZones', group: 'serversConnections', kind: 'adminZone' },
  { id: 'accessMethods', group: 'appsInterfaces' },
  { id: 'applicationCategories', group: 'appsInterfaces' },
  { id: 'networkSegments', group: 'serversConnections' },
  { id: 'entities', group: 'serversConnections', kind: 'entity' },
  { id: 'ipAddressTypes', group: 'serversConnections' },
  { id: 'serverKinds', group: 'serversConnections', kind: 'serverKind' },
  { id: 'serverRoles', group: 'serversConnections', kind: 'serverRole' },
  { id: 'technologyFamilies', group: 'serversConnections' },
  { id: 'connectionTypes', group: 'serversConnections', kind: 'connectionType' },
  { id: 'domains', group: 'serversConnections', kind: 'domain' },
  { id: 'subnets', group: 'serversConnections', kind: 'subnet' },
  { id: 'hostingTypes', group: 'locations', kind: 'hosting' },
  { id: 'serverProviders', group: 'locations' },
  { id: 'lifecycleStates', group: 'appsInterfaces', lockedCodes: ['proposed', 'active', 'deprecated', 'retired'] },
  { id: 'interfaceProtocols', group: 'appsInterfaces' },
  { id: 'interfaceDataCategories', group: 'appsInterfaces' },
  { id: 'interfaceTriggerTypes', group: 'appsInterfaces' },
  { id: 'interfacePatterns', group: 'appsInterfaces' },
  { id: 'interfaceFormats', group: 'appsInterfaces' },
  { id: 'interfaceAuthModes', group: 'appsInterfaces' },
  { id: 'incidentCategories', group: 'incidents' },
];

const CLASSIFICATION_LISTS: ReadonlySet<ListId> = new Set<ListId>(classificationListIds);

const listTitleKey = (id: ListId) => `pages.settings.lists.${id}.title`;
const listDescriptionKey = (id: ListId) => `pages.settings.lists.${id}.description`;
const listUsageKey = (id: ListId) => `pages.settings.lists.${id}.usage`;
/** Lists whose purpose or order the rows do not show: their description goes in a tooltip beside the title. */
const HINTED_LISTS: ReadonlySet<ListId> = new Set<ListId>([
  'adminZones', 'domains', 'entities', 'hostingTypes', 'lifecycleStates', 'serverKinds', 'serverRoles', 'technologyFamilies',
  ...classificationListIds,
]);

/** Every list of the page, each one a field of the page's autosave. */
const ALL_LISTS: ListId[] = [...enumListIds, 'connectionTypes', 'subnets', 'domains'];

/** A subnet has no name: its site and CIDR identify it, the CIDR names it. */
type SubnetKey = { location_id: string; cidr: string };
const subnetKeyOf = (row: SubnetOption): SubnetKey | null => (row.location_id && row.cidr ? { location_id: row.location_id, cidr: row.cidr } : null);

/**
 * A subnet is known by its site and its CIDR. Its usage is read under the key it is stored with
 * (`stored`, by row id), so that a row whose site or CIDR was just changed is checked as saved.
 */
function subnetIdentity(stored: Map<string, SubnetKey>): EnumEditorRowIdentity<any> {
  const keyOf = (row: SubnetOption & { localId?: string }) => (row.localId && stored.get(row.localId)) || subnetKeyOf(row);
  return {
    key: (row) => { const key = keyOf(row); return key ? `${key.location_id}:${key.cidr}` : ''; },
    usageKey: keyOf,
    name: (row: SubnetOption) => row.cidr || '',
  };
}

/** A refusal that names no value: the server failed or could not be reached. */
const failedWhole = (error: unknown) => {
  const status = (error as { response?: { status?: number } } | null)?.response?.status;
  return typeof status !== 'number' || status >= 500;
};

/** A cell a refused save put back: marked, with the reason, until the person changes it. */
// `announce`: the refusal's name on the cell whose reason is read out, the first one it marks (once
// per refusal); the other cells it marks carry none.
type CellRefusal = { localId: string; column: string; keys: string[]; error: unknown; announce?: string };
/** A refusal that put no cell back: its reason goes under the list. */
type ListRefusal = { error: unknown; announce: string };

/** A list's rows as compared with the stored ones (`sameAsStored`): what the server holds or is asked for. */
const rowsKeyOf = (rows: any[]) => rowsKey(rows);
const storedKeyOf = (state: SettingsState, id: ListId) => rowsKey(((state.baseline as Record<string, unknown> | null)?.[id] as any[] | undefined) || []);

/** The checks of a list's own columns (subnets, classification levels), by row. */
function ownIssues(id: ListId, rows: any[]): Map<number, ListIssue[]> {
  if (id === 'subnets') return subnetIssues(rows);
  if (CLASSIFICATION_LISTS.has(id)) return levelIssues(rows);
  return new Map();
}

/**
 * The page's own checks before a list is sent, those the server makes: every name given and valid
 * (unique, not another row's code, no comma where the CSV serializes the list with commas), no two
 * values shown with the same name in the person's language, the list's own columns valid, and a
 * classification with a level still offered.
 */
function listReady(state: SettingsState, id: ListId, rows: any[], locale: CatalogLocale): boolean {
  if (ownIssues(id, rows).size > 0) return false;
  if (CLASSIFICATION_LISTS.has(id) && !rows.some((row) => !row.deprecated)) return false;
  if (id === 'subnets') return true;
  const skipCodes = new Set((state.baseline?.lockedCodes?.[id] || []).map((code) => code.toLowerCase()));
  const options = { forbidComma: id === 'accessMethods', skipCodes };
  const defaults = catalogDefaults(id as CatalogList);
  return catalogEditorIssues(rows, (row) => shownCatalogName(row as EnumItem, locale, defaults), options).size === 0;
}

/** The columns of a list of names: the name, the list's own columns, then "Stop offering". */
function enumColumns(kind: SectionKind | undefined, t: TFunction, placeholder?: string): EnumEditorColumn<any>[] | undefined {
  if (kind === 'hosting') return [nameColumn(t, '35%', placeholder), hostingCategoryColumn(t, '35%'), retiredColumn(t, '15%')];
  if (kind === 'serverKind') return [nameColumn(t, '45%', placeholder), physicalColumn(t, '15%'), retiredColumn(t, '20%')];
  if (kind === 'serverRole') return [nameColumn(t, '40%', placeholder), graphTierColumn(t, 'center', '25%'), retiredColumn(t, '15%')];
  if (kind === 'entity') return [nameColumn(t, '40%', placeholder), graphTierColumn(t, 'top', '25%'), retiredColumn(t, '15%')];
  return undefined;
}

/** The other fields of a new row of a list. */
function newRowOf(id: ListId, kind: SectionKind | undefined, defaultLocationId: string): Record<string, unknown> {
  if (kind === 'hosting') return { category: 'cloud' };
  if (kind === 'serverKind') return { is_physical: false };
  if (kind === 'serverRole') return { graph_tier: 'center' };
  if (kind === 'entity') return { graph_tier: 'top' };
  if (kind === 'domain') return { dns_suffix: '', system: false };
  if (kind === 'subnet') return { location_id: defaultLocationId, cidr: '', network_zone: 'lan', description: '' };
  if (kind === 'level') return id === 'businessCriticalityLevels' ? { description: '', maxMtdMinutes: null } : { description: '' };
  return {};
}

type ItSettingsListsProps = {
  title: string;
  /** The page's tab row. */
  tabs: React.ReactNode;
  /** The Lists tab is the one on screen; otherwise the lists stay mounted, hidden, under `netbox`. */
  listsShown: boolean;
  netbox: React.ReactNode;
  /** The save state of the Netbox mappings, shown in the header while the Netbox tab is on screen. */
  netboxStatus?: AutosaveStatus;
};

/**
 * The lists of the IT landscape settings. One autosave for the page, one field per list: a change
 * sends the list alone (`PATCH`) once its rows pass the checks, a text after its delay or when the
 * field loses the focus. A refused save shows the stored rows again and the refusal under the list.
 */
export default function ItSettingsLists({ title, tabs, listsShown, netbox, netboxStatus }: ItSettingsListsProps) {
  const { t } = useTranslation(['it', 'common']);
  const { t: tc } = useTranslation('common');
  const locale = useCatalogLocale();
  const listHint = (id: ListId) => (HINTED_LISTS.has(id) ? t(listDescriptionKey(id)) : undefined);
  const { hasLevel } = useAuth();
  const readOnly = !hasLevel('settings', 'admin');
  const queryClient = useQueryClient();
  const { data, isError } = useItOpsSettings();
  // The refusals of the lists: by cell when the save changed cells, else of the whole list (until
  // the next save of the list that goes through). While one shows, the page says "Not saved".
  const [cellRefusals, setCellRefusals] = React.useState<Partial<Record<ListId, CellRefusal[]>>>({});
  const [listRefusals, setListRefusals] = React.useState<Partial<Record<ListId, ListRefusal>>>({});
  // The sections open: a folded one does not show its refusals, a refusal that comes opens its own.
  // Kept in a ref: opening a section renders only that section, and the page again only when the
  // section shows a refusal (rendering every open list at each click grows with the lists open).
  const openSections = React.useRef<Set<ListId>>(new Set());
  // The last refusal that opened each section: a new one opens it again.
  const [openRequests, setOpenRequests] = React.useState<Partial<Record<ListId, object>>>({});
  const [, renderPage] = React.useReducer((count: number) => count + 1, 0);
  const sectionToggled = (id: ListId, open: boolean) => {
    if (open) openSections.current.add(id); else openSections.current.delete(id);
    if (listRefusals[id] || cellRefusals[id]?.length) renderPage();
  };
  const requested = useRequestedValues();
  const [state, applyAction] = React.useReducer(reducer, initialState);
  // The editors hand their rows to the page inside a transition, which React may not have rendered yet when
  // the page is left. This copy takes each action as it is sent, so a save reads the rows as last typed.
  const latestStateRef = React.useRef(state);
  const dispatch = React.useCallback((action: Action) => {
    latestStateRef.current = reducer(latestStateRef.current, action);
    applyAction(action);
  }, []);

  // The marks of each list on a row it still shows (a list loaded again with other rows marks none).
  const marksShown = (Object.entries(cellRefusals) as Array<[ListId, CellRefusal[] | undefined]>).map(([id, marks]) => {
    const shown = new Set(listRows(latestStateRef.current, id).map((row: any) => row.localId));
    return [id, (marks ?? []).filter((one) => shown.has(one.localId))] as const;
  });
  // The refusals on screen: on the lists tab, in an open section, a reason under a list or a mark.
  const refused = listsShown && (
    (Object.entries(listRefusals) as Array<[ListId, ListRefusal | undefined]>).some(([id, one]) => !!one && openSections.current.has(id))
    || marksShown.some(([id, marks]) => marks.length > 0 && openSections.current.has(id)));
  // The lists show their refusals themselves (marks, reasons under a list): only those count.
  const autosave = useSettingsAutosave({ refused, refusalShown: () => false });

  const { data: locations } = useLocationOptions();
  // The refusal that last put each cell's stored value back, by list, row and column: its field
  // drops the text typed under the cursor.
  const [putBacks, setPutBacks] = React.useState<ReadonlyMap<string, object>>(new Map());
  // Counts the refusals, to name each one its list reads out.
  const refusalCount = React.useRef(0);
  const putBackKey = (id: ListId, localId: string, column: string) => `${id}|${localId}|${column}`;

  // Hydrate from the query on first load, or when nothing is being edited: a refetch must never replace a draft.
  const hasDrafts = Object.values(state.dirty).some(Boolean) || autosave.isBusy();
  React.useEffect(() => {
    if (!data) return;
    if (state.baseline === null || (!hasDrafts && data !== state.baseline)) dispatch({ type: 'hydrate', payload: data });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // The save of a list reads its rows when it runs: a save waiting behind another one of the same
  // list then sends the codes the first one brought back.
  const saveOf = React.useCallback((id: ListId) => async () => {
    const rows = sendableRows(latestStateRef.current, id);
    if (!listReady(latestStateRef.current, id, rows, locale) || sameAsStored(latestStateRef.current, id, rows)) return SETTINGS_NOTHING_SAVED;
    try {
      const next = await requested.send(id, rowsKeyOf(rows), () => updateItOpsSettings({ [id]: stripLocalIds(rows) } as Partial<ItOpsSettings>));
      queryClient.setQueryData(['it-ops-settings'], next);
      dispatch({ type: 'saved', id, sent: rows, saved: next });
      setListRefusals((current) => (id in current ? { ...current, [id]: undefined } : current));
      if (CLASSIFICATION_LISTS.has(id)) {
        // The levels name and rank the classification of applications, interfaces and connections.
        void queryClient.invalidateQueries({ queryKey: ['application-classification-catalog'] });
        void queryClient.invalidateQueries({ predicate: (query) => ['application', 'app-filter', 'interface', 'connection'].some((prefix) => String(query.queryKey[0]).startsWith(prefix)) });
      }
    } catch (error) {
      if (!isTransientSaveFailure(error)) {
        // Refused: each cell still showing what was sent shows its stored value again, marked with
        // the reason; a cell changed since keeps the change, which goes next. A failure that names
        // no value is said under the list. A refusal that puts nothing back (everything sent was
        // changed since) is not one of what is shown: nothing is said, what is shown goes next.
        const putBack = refusedCells(latestStateRef.current, id, rows);
        const cells = failedWhole(error) ? [] : putBack;
        const shownBefore = listRows(latestStateRef.current, id);
        dispatch({ type: 'refused', id, sent: rows });
        if (sameRows(listRows(latestStateRef.current, id), shownBefore)) return SETTINGS_NOTHING_SAVED;
        // A refusal shows: its section opens if folded (the person may fold it again).
        const refusal = {};
        openSections.current.add(id);
        setOpenRequests((current) => ({ ...current, [id]: refusal }));
        setPutBacks((current) => {
          const next = new Map(current);
          for (const { localId, column } of putBack) next.set(putBackKey(id, localId, column), refusal);
          return next;
        });
        refusalCount.current += 1;
        const announce = `refusal-${refusalCount.current}`;
        if (cells.length === 0) setListRefusals((current) => ({ ...current, [id]: { error, announce } }));
        else {
          const added: CellRefusal[] = [];
          for (const { localId, key, column } of cells) {
            const same = added.find((one) => one.localId === localId && one.column === column);
            if (same) same.keys.push(key);
            else added.push({ localId, column, keys: [key], error, announce: added.length === 0 ? announce : undefined });
          }
          setCellRefusals((current) => ({
            ...current,
            [id]: [...(current[id] ?? []).filter((one) => !added.some((other) => other.localId === one.localId && other.column === one.column)), ...added],
          }));
        }
      }
      throw error;
    }
  }, [dispatch, locale, queryClient, requested]);

  /** A list changed: it waits to be sent (a text) or goes at once (a choice), unless the checks refuse it. */
  const changeList = React.useCallback((id: ListId, items: any[], how: 'type' | 'choose' = 'type') => {
    if (readOnly) return;
    // A refused cell the person changes, or whose row goes, loses its mark and its reason.
    const before = new Map(listRows(latestStateRef.current, id).map((row: any) => [row.localId, row]));
    const after = new Map(items.map((row: any) => [row.localId, row]));
    const changed = (one: CellRefusal) => !after.has(one.localId)
      || cellChanged(before.get(one.localId), after.get(one.localId), one.keys, one.column);
    setCellRefusals((current) => (current[id]?.some(changed) ? { ...current, [id]: current[id]!.filter((one) => !changed(one)) } : current));
    dispatch({ type: 'setList', id, items });
    const current = latestStateRef.current;
    const rows = sendableRows(current, id);
    // The rows the server holds or was last asked for again: nothing to send.
    const save = listReady(current, id, rows, locale) && rowsKeyOf(rows) !== requested.held(id, storedKeyOf(current, id)) ? saveOf(id) : null;
    if (how === 'choose') autosave.choose(id, save);
    else autosave.type(id, save);
  }, [autosave, dispatch, locale, readOnly, requested, saveOf]);

  const refusalText = (error: unknown) => getApiErrorMessage(error, t, t('pages.settings.updateFailed'));
  /** Under the list: a refusal of the whole list, and those of cells the editor does not show; one line per reason. */
  const refusal = (id: ListId, shownColumns: string[]) => {
    const errors = [listRefusals[id]?.error, ...(cellRefusals[id] ?? []).filter((one) => !shownColumns.includes(one.column)).map((one) => one.error)];
    const texts = [...new Set(errors.filter(Boolean).map(refusalText))];
    return texts.map((text) => <Typography key={text} sx={{ fontSize: 12, color: 'kanap.danger', mt: 1 }}>{text}</Typography>);
  };

  // Locked rows come from the server (lifecycle statuses, system domains); protected rows are defaults it re-adds.
  const editorGuards = (id: ListId) => ({
    usageList: id,
    lockedCodes: state.baseline?.lockedCodes?.[id] ?? sections.find((section) => section.id === id)?.lockedCodes,
    protectedCodes: state.baseline?.protectedCodes?.[id],
    readOnly,
  });

  // Restore the default lists: what waits is sent first, then every list takes the server's answer.
  const dialogs = useKanapDialogs();
  const notify = useNotify();
  const [restoring, setRestoring] = React.useState(false);
  const restore = async () => {
    const confirmed = await dialogs.confirm({
      title: t('pages.settings.restore.title'),
      message: t('pages.settings.restore.message'),
      confirmLabel: t('pages.settings.restore.confirm'),
    });
    if (!confirmed) return;
    setRestoring(true);
    try {
      await autosave.flush();
      const next = await resetItOpsSettingsToDefaults();
      queryClient.setQueryData(['it-ops-settings'], next);
      dispatch({ type: 'hydrate', payload: next });
      // Every list now shows what is stored: a refusal kept from before the restore no longer applies.
      for (const id of ALL_LISTS) autosave.choose(id, null);
      setCellRefusals({});
      setListRefusals({});
      void queryClient.invalidateQueries({ queryKey: ['it-ops-catalog-labels'] });
      void queryClient.invalidateQueries({ queryKey: ['application-classification-catalog'] });
      notify({ message: t('pages.settings.restore.done'), tone: 'success' });
    } catch (error) {
      notify({ message: getApiErrorMessage(error, t, t('pages.settings.restore.failed')), tone: 'info' });
    } finally {
      setRestoring(false);
    }
  };

  // The trusts of a domain: a dialog over the list, its domains named as the rest of the application names them.
  const [trustsOf, setTrustsOf] = React.useState<{ item: DomainOption; save: (trusts: DomainOption['trusts']) => void } | null>(null);
  const domainName = (domain: DomainOption) => shownCatalogName(domain as unknown as EnumItem, locale, catalogDefaults('domains'));
  const networkZones = React.useMemo(() => localizeCatalogList(state.enums.networkSegments || [], locale, catalogDefaults('networkSegments')), [locale, state.enums.networkSegments]);
  const defaultLocationId = locations?.[0]?.id || '';

  // The stored key of each subnet row, taken while the list is as stored.
  const storedSubnetKeys = React.useRef(new Map<string, SubnetKey>());
  const shownState = latestStateRef.current;
  if (shownState.baseline && !shownState.dirty.subnets) {
    storedSubnetKeys.current = new Map(listRows(shownState, 'subnets').flatMap((row: any) => {
      const key = subnetKeyOf(row);
      return row.localId && key ? [[row.localId, key] as [string, SubnetKey]] : [];
    }));
  }

  /**
   * The issues of a list's rows, in the person's language: its own columns' checks, and the cells a
   * refused save put back, each with its reason (read out under the first cell the refusal marked).
   */
  const rowIssuesOf = (id: ListId, shownColumns: string[]) => (rows: any[]) => {
    const issues = new Map<number, EnumEditorRowIssue[]>();
    // A row added and left empty says nothing: it is never sent.
    for (const [index, list] of ownIssues(id, rows)) if (!isBlankRow(id, rows[index])) issues.set(index, list.map((issue) => ({ column: issue.column, text: t(`pages.settings.issues.${issue.key}`, issue.params) })));
    rows.forEach((row, index) => {
      for (const one of cellRefusals[id] ?? []) {
        if (one.localId !== row.localId || !shownColumns.includes(one.column)) continue;
        issues.set(index, [...(issues.get(index) ?? []), { column: one.column, text: refusalText(one.error) }]);
      }
    });
    return issues;
  };

  /** The editor of a list: the shared props, then those of its kind. */
  const editorOf = (section: SectionConfig) => {
    const { id, kind } = section;
    const exampleKey = nameExampleKey[id];
    const namePlaceholder = exampleKey ? t(`pages.settings.placeholders.${exampleKey}`) : undefined;
    const props: EnumEditorProps<any> = {
      // The rows as last dispatched: a save's answer rendered before the editor's last change would bring back older rows.
      items: listRows(shownState, id),
      onChange: (next, how) => changeList(id, withLocalIds(next, id), how),
      onCommit: autosave.commit,
      newRow: () => newRowOf(id, kind, defaultLocationId),
      namePlaceholder,
      defaults: id === 'subnets' ? undefined : catalogDefaults(id as CatalogList),
      forbidComma: id === 'accessMethods',
      columns: enumColumns(kind, tc, namePlaceholder),
      ...editorGuards(id),
    };
    if (kind === 'connectionType') Object.assign(props, { columns: connectionTypeColumns(t, tc, locale) });
    if (kind === 'domain') Object.assign(props, { columns: domainColumns(t, tc, (item, save) => setTrustsOf({ item, save }), readOnly) });
    if (kind === 'subnet') Object.assign(props, { columns: subnetColumns(t, tc, locations || [], networkZones), rowIdentity: subnetIdentity(storedSubnetKeys.current), translatable: false, focusKey: 'cidr' });
    if (kind === 'adminZone') Object.assign(props, { columns: adminZoneColumns(t, tc), reorder: true, translateDescription: true });
    if (kind === 'level') Object.assign(props, { columns: levelColumns(t, tc, id, namePlaceholder ?? ''), reorder: true, translateDescription: true, keepOneOffered: true });
    // The editor's default columns are the name and "Stop offering".
    const shownColumns = (props.columns ?? [{ key: 'label' }, { key: 'deprecated' }]).map((column) => String(column.key));
    props.rowIssues = rowIssuesOf(id, shownColumns);
    props.putBackOf = (row, column) => putBacks.get(putBackKey(id, row.localId, column));
    return (
      <>
        <EnumEditor {...props} />
        {refusal(id, shownColumns)}
      </>
    );
  };

  const hintOf = (id: ListId) => {
    if (!HINTED_LISTS.has(id)) return undefined;
    // The order of the administration zones says how sensitive each one is.
    return id === 'adminZones' ? `${t(listDescriptionKey(id))} ${t('pages.settings.lists.adminZones.orderHint')}` : t(listDescriptionKey(id));
  };

  // The refusals read out, outside the sections: each once, when it comes, also in a folded section
  // or on a row out of view; one that stays keeps its node, so a later one does not have it read again.
  const announced = [
    ...Object.values(listRefusals).flatMap((one) => (one ? [[one.announce, refusalText(one.error)] as const] : [])),
    ...marksShown.flatMap(([, marks]) => marks.flatMap((one) => (one.announce ? [[one.announce, refusalText(one.error)] as const] : []))),
  ];
  return (
    <SettingsPage
      title={title}
      tabs={tabs}
      status={listsShown ? autosave.status : netboxStatus}
      actions={listsShown && data ? <Button variant="action" onClick={() => void restore()} disabled={restoring}>{t('pages.settings.restore.action')}</Button> : undefined}
      history={(
        <SettingsHistoryButton key={listsShown ? 'lists' : 'netbox'} pageId={listsShown ? 'it.settings-lists' : 'it.settings-netbox'} />
      )}
      readOnly={readOnly}
      loading={listsShown && !data && !isError}
      error={listsShown && isError ? t('pages.settings.loadFailed') : undefined}
    >
      {/* Kept mounted while hidden: a list draft not yet saved survives a visit to the Netbox tab. */}
      <Box sx={{ display: listsShown ? 'flex' : 'none', flexDirection: 'column', gap: 2 }}>
        {!!autosave.error && <Typography role="alert" sx={{ fontSize: 12, color: 'kanap.danger' }}>{autosaveErrorMessage(autosave.error, t, t('pages.settings.updateFailed'))}</Typography>}
        {announced.length > 0 && (
          <Box sx={visuallyHiddenSx}>
            {announced.map(([key, text]) => <span key={key} role="alert">{text}</span>)}
          </Box>
        )}
        <Stack spacing={3}>
          {listGroupIds.map((groupId, groupIndex) => {
            const groupSections = sections
              .filter((section) => section.group === groupId)
              .map((section) => ({ ...section, title: t(listTitleKey(section.id)) }));
            if (groupId !== 'classification') groupSections.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
            return (
              <SettingsGroup key={groupId} title={t(`pages.settings.groups.${groupId}.title`)} showDivider={groupIndex > 0}>
                {groupSections.map((section) => (
                  <SettingsSection key={section.id} title={section.title} description={t(listUsageKey(section.id))} hint={hintOf(section.id)} openRequest={openRequests[section.id]} onExpandedChange={(open) => sectionToggled(section.id, open)}>
                    {editorOf(section)}
                  </SettingsSection>
                ))}
              </SettingsGroup>
            );
          })}
        </Stack>
      </Box>
      <DomainTrustsDialog
        domain={trustsOf?.item ?? null}
        domains={state.domains}
        nameOf={domainName}
        onClose={() => setTrustsOf(null)}
        onSave={(trusts) => trustsOf?.save(trusts)}
      />
      {netbox}
    </SettingsPage>
  );
}
