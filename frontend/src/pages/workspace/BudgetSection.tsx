import TextTooltip from '../../components/workspace/TextTooltip';
import { Fragment, useCallback, useMemo, useState } from 'react';
import { Box, Typography, Stack, Button, Checkbox, Divider, FormControlLabel, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, Tooltip } from '@mui/material';
import { useTheme, type Theme } from '@mui/material/styles';
import type { DashboardTileConfig } from './hooks/useDashboardConfig';
import TileSection, { type SectionEditing, type SectionEntry } from './TileSection';
import { editTileList } from './tileListEditing';
import { textTabSx, textTabsSx } from '../../theme/formSx';
import { getDotColor } from '../../utils/statusColors';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { formatCompactAmount, formatThousandsAmount } from '../../i18n/formatters';
import { useLocale } from '../../i18n/useLocale';
import { formatShortDate, formatShortInstantDate } from '../../lib/dateFormat';
import { localTodayYmd } from '../../lib/datetime';
import DashboardTile from './tiles/DashboardTile';
import { AmountColumnKey, amountFieldKey, slotYear, YearSlot, yearSlotLabel } from '../../components/finance/amountColumns';
import { useBudgetColumns } from '../../hooks/useBudgetColumns';
import type { BudgetOperationScope as NatureScope } from '../../services/budgetOperations';
import { buildItemPath, formatItemRef, itemAddress } from '../../utils/item-ref';
import ItemScopeTabs from '../operations/ItemScopeTabs';
import type { BudgetSummaryRow } from '../reports/useReportScope';
import {
  type ColumnFilters,
  type BudgetScope,
  costCenterTotalsRequest,
  countRequest,
  currentYearField,
  keepValues,
  lineTotalRequest,
  nextYearField,
  readCostCenterTotals,
  readLineTotal,
  readTopIncreases,
  topIncreasesRequest,
} from '../reports/reportAggregates';
import { ACTIVE_TASK_STATUSES } from '../tasks/task.constants';
import { useBudgetAggregate, useBudgetAggregates } from '../reports/useBudgetAggregate';
import FxMissingNotice, { FxMissingMark } from '../../components/finance/FxMissingNotice';
import { mergeFxMissing, type FxMissing } from '../../components/finance/fxMissing';

type ServerListResponse<T> = { items: T[]; total: number; page: number; limit: number };

/** A tile row that opens what it names: neutral text, the hover background only. */
const ROW_LINK_SX = { color: 'inherit', textDecoration: 'none', borderRadius: '5px', mx: -0.5, px: 0.5, '&:hover': { bgcolor: 'kanap.bg.hover' } } as const;

type SnapshotTotals = {
  [amount: string]: number | FxMissing[] | string | null | undefined;
  fxMissing?: FxMissing[];
  reportingCurrency?: string | null;
};

/** The reporting currency a totals or aggregate answer names. Null when it names none: never a guessed code. */
function reportingCurrencyOf(data: { reportingCurrency?: unknown } | null | undefined): string | null {
  const code = data?.reportingCurrency;
  return typeof code === 'string' && code.trim() ? code.trim() : null;
}

/**
 * Every year and column from each list's totals; the combined total comes from the server. The
 * amounts left out for lack of an exchange rate: the three answers' entries together. The reporting
 * currency is the combined total's, else either nature's: the three name the same tenant currency.
 */
function useBudgetSnapshot(enabled: boolean) {
  return useQuery({
    queryKey: ['budget-lines-summary', 'dashboard', 'snapshot'],
    enabled,
    queryFn: async ({ signal }) => {
      const endpoints = [
        ['opex', '/spend-items/summary/totals'],
        ['capex', '/budget-lines/summary/totals?nature=capex'],
        ['all', '/budget-lines/summary/totals'],
      ] as const;
      const totals = await Promise.all(endpoints.map(async ([scope, endpoint]) => {
        const res = await api.get<SnapshotTotals>(endpoint, { signal });
        return [scope, res.data] as const;
      }));
      const byScope = Object.fromEntries(totals) as Record<BudgetScope, SnapshotTotals>;
      return {
        totals: byScope as unknown as Record<BudgetScope, Record<string, number>>,
        fxMissing: mergeFxMissing(...totals.map(([, data]) => data?.fxMissing)),
        reportingCurrency: reportingCurrencyOf(byScope.all) ?? reportingCurrencyOf(byScope.opex) ?? reportingCurrencyOf(byScope.capex),
      };
    },
    staleTime: 5 * 60 * 1000,
  });
}

type MyTask = { id: string; item_number: number | null; title: string | null; due_date: string | null };

/**
 * The open tasks assigned to the user: their count (`total`) and the next five by due date. The
 * list sorts a missing due date last (PostgreSQL's default for an ascending sort), so the tasks
 * with a due date come first.
 */
function useMyTasksSummary(userId: string | null | undefined, enabled: boolean) {
  return useQuery({
    enabled: enabled && !!userId,
    queryKey: ['dashboard', 'my-tasks', userId],
    queryFn: async () => {
      const params: Record<string, any> = {
        limit: 5,
        sort: 'due_date:ASC',
        assigneeUserId: userId,
        filters: JSON.stringify({ status: { filterType: 'set', values: ACTIVE_TASK_STATUSES } }),
      };
      const res = await api.get<ServerListResponse<MyTask>>('/tasks', { params });
      return res.data;
    },
    staleTime: 60 * 1000,
  });
}

/**
 * The five contracts due next, today included (the server filters and sorts): a renewing contract on
 * its next cancellation deadline, any other on its end (`next_due_date`, the contract list's order).
 * A contract that stops before its deadline shows its end, not that deadline.
 */
function useNextContractRenewal(enabled: boolean) {
  const today = localTodayYmd();
  return useQuery({
    queryKey: ['dashboard', 'next-contract-renewal', today],
    enabled,
    queryFn: async () => {
      const filters = {
        next_due_date: { filterType: 'date', type: 'greaterThanOrEqual', dateFrom: today },
      };
      const params: Record<string, any> = {
        limit: 5,
        sort: 'next_due_date:ASC',
        filters: JSON.stringify(filters),
      };
      const res = await api.get<ServerListResponse<{ id: string; item_number?: number | null; name: string; next_due_date?: string | null }>>('/contracts', { params });
      return res.data;
    },
    staleTime: 60 * 1000,
  });
}

/**
 * The hygiene checks. One filter, keyed by column ids of the OPEX and CAPEX lists, drives both the
 * count and the link to the list, so the number on the tile is the number of rows the list shows.
 */
type HygieneKey = 'noItOwner' | 'noBusinessOwner' | 'noPayingCompany' | 'noCostCenter' | 'noBudgetNextYear' | 'accountOutsideChart' | 'entryToCheck'
  | 'runBuildToCheck' | 'linkedValuesToCheck';
/** `hideAtZero`: a check of an optional setting (quantity and price, linked values), shown only when it counts lines. */
type HygieneCheck = { key: HygieneKey; tone: 'warning' | 'error'; filter: ColumnFilters; hideAtZero?: boolean };

/**
 * Next year's default column is zero: a line without a version that year reads 0 (an amount is
 * never blank), so one number condition covers "no amount" and "zero".
 */
const ZERO_AMOUNT = { filterType: 'number', type: 'equals', filter: 0 };

function hygieneChecks(metric: AmountColumnKey): HygieneCheck[] {
  return [
    { key: 'noItOwner', tone: 'warning', filter: { owner_it_name: keepValues([null]) } },
    { key: 'noBusinessOwner', tone: 'warning', filter: { owner_business_name: keepValues([null]) } },
    { key: 'noPayingCompany', tone: 'warning', filter: { paying_company_name: keepValues([null]) } },
    { key: 'noCostCenter', tone: 'warning', filter: { cost_center_label: keepValues([null]) } },
    { key: 'noBudgetNextYear', tone: 'warning', filter: { [nextYearField(metric)]: ZERO_AMOUNT } },
    // The checks of the list's "To check" column: each count opens the list on its own check only.
    { key: 'accountOutsideChart', tone: 'error', filter: { to_check: keepValues(['coa_mismatch']) } },
    // Lines whose account expects quantity and price, with a column not built so (lot B12a).
    { key: 'entryToCheck', tone: 'warning', filter: { to_check: keepValues(['quantity_price']) }, hideAtZero: true },
    // Lines whose values propose a Run or build, or a value of another dimension, they do not hold (lot B2).
    { key: 'runBuildToCheck', tone: 'warning', filter: { to_check: keepValues(['run_build']) }, hideAtZero: true },
    { key: 'linkedValuesToCheck', tone: 'warning', filter: { to_check: keepValues(['linked_values']) }, hideAtZero: true },
  ];
}

/** The unified list opened on exactly these filters (the list restores no stored search over them). */
function listHref(scope: BudgetScope, filters: ColumnFilters): string {
  return `/ops/budget?${new URLSearchParams({ filters: JSON.stringify(scope === 'all' ? filters : { ...filters, nature: keepValues([scope]) }) }).toString()}`;
}

/** The hygiene counts of one type: Enabled lines (not ended before 1 January, the list's default) passing each check, no row built. */
function useHygieneCounts(scope: NatureScope, checks: readonly HygieneCheck[] | null, enabled: boolean) {
  // The lines the list shows by default: Enabled, not ended before 1 January of this year.
  const requests = useMemo(() => (checks ? checks.map((check) => countRequest(check.filter, 'enabled')) : null), [checks]);
  const counts = useBudgetAggregates(scope, requests, { enabled });
  const data = useMemo(
    () => (counts.data && checks ? Object.fromEntries(checks.map((check, i) => [check.key, counts.data![i].total.count])) as Record<HygieneKey, number> : undefined),
    [counts.data, checks],
  );
  return { data, isLoading: enabled && (counts.isLoading || !checks), isError: counts.isError, refetch: counts.refetch };
}

type MyBudgetRole = 'itOwner' | 'businessOwner' | 'budgetHolder';
type ProfileName = { email?: string | null; first_name?: string | null; last_name?: string | null } | null | undefined;

/**
 * The user's name as the lists show it in the owner columns (server `displayNameSql`): first and
 * last names trimmed, joined by one space, else the email.
 */
function ownerDisplayName(profile: ProfileName): string {
  return [profile?.first_name?.trim(), profile?.last_name?.trim()].filter(Boolean).join(' ') || profile?.email || '';
}

/**
 * The user's name as the lists show it in the budget holder column (the cost center tree's
 * `owner_name`: `TRIM(CONCAT(first, ' ', last))`, PostgreSQL trimming spaces only), else the email.
 */
function holderDisplayName(profile: ProfileName): string {
  return `${profile?.first_name ?? ''} ${profile?.last_name ?? ''}`.replace(/^ +| +$/g, '') || profile?.email || '';
}

/** One filter per role, on the list's name columns: the link opens the list on the same filter. */
function myBudgetFilters(profile: ProfileName): Array<{ role: MyBudgetRole; filter: ColumnFilters }> | null {
  const owner = ownerDisplayName(profile);
  const holder = holderDisplayName(profile);
  if (!owner || !holder) return null;
  return [
    { role: 'itOwner', filter: { owner_it_name: keepValues([owner]) } },
    { role: 'businessOwner', filter: { owner_business_name: keepValues([owner]) } },
    { role: 'budgetHolder', filter: { budget_holder_name: keepValues([holder]) } },
  ];
}

const MY_TOP_LINES = 3;

type MyLine = { id: string; ref: string | null; path: string; name: string; value: number };

/**
 * Per role: the Enabled lines (not ended before 1 January) in the user's name and their sum of this
 * year's default column (the total covers every line), plus the role's three largest lines on that
 * column. A line in the top three of all roles together is in the top three of each role it holds,
 * so the three requests give the user's top lines without a request of their own.
 */
function useMyBudget(scope: BudgetScope, profile: ProfileName, metric: AmountColumnKey, enabled: boolean) {
  const roles = useMemo(() => myBudgetFilters(profile), [profile]);
  // On the unified list, the type as a filter: there `item_number` is the line's BL number.
  const requests = useMemo(() => (roles ? roles.map((role) => {
    const request = lineTotalRequest(scope === 'all' ? role.filter : { ...role.filter, nature: keepValues([scope]) }, metric);
    request.spec = {
      ...request.spec,
      groupBy: ['id', 'product_name', 'item_number'],
      order: [{ by: 'measure', id: 'value', dir: 'DESC' }],
      limit: MY_TOP_LINES,
    };
    return request;
  }) : null), [roles, metric, scope]);
  const query = useBudgetAggregates('all', requests, { enabled });
  const rows = useMemo(
    () => (roles && query.data ? roles.map((role, i) => ({ ...role, ...readLineTotal(query.data![i]) })) : []),
    [roles, query.data],
  );
  const topLines = useMemo(() => {
    const byId = new Map<string, MyLine>();
    for (const result of query.data ?? []) {
      for (const group of result.groups ?? []) {
        const id = group.keys[0] ?? '';
        const itemNumber = group.keys[2] != null && group.keys[2] !== '' ? Number(group.keys[2]) : null;
        const ref = itemNumber != null && Number.isFinite(itemNumber) ? formatItemRef('budget', itemNumber) : null;
        byId.set(id, { id, ref, path: buildItemPath('budget', ref ?? id), name: group.keys[1] || '\u2014', value: group.values.value ?? 0 });
      }
    }
    return [...byId.values()].sort((a, b) => b.value - a.value).slice(0, MY_TOP_LINES);
  }, [query.data]);
  const reportingCurrency = (query.data ?? []).reduce<string | null>((found, result) => found ?? reportingCurrencyOf(result), null);
  return { rows, topLines, fxMissing: query.fxMissing, reportingCurrency, isLoading: query.isLoading, isError: query.isError, refetch: query.refetch };
}

/** This year's default column by cost center, the five largest (lines without one in the ranking too). */
function useCostCenterTotals(scope: BudgetScope, metric: AmountColumnKey, enabled: boolean) {
  const request = useMemo(() => costCenterTotalsRequest(metric, 5), [metric]);
  const query = useBudgetAggregate(scope, request, { enabled });
  const rows = useMemo(() => readCostCenterTotals(query.data), [query.data]);
  return { rows, fxMissing: query.data?.fxMissing, reportingCurrency: reportingCurrencyOf(query.data), isLoading: enabled && query.isLoading, isError: query.isError, refetch: query.refetch };
}

type RecentUpdate = { scope: NatureScope; id: string; ref: string; name: string; at: string | null };

function useRecentUpdates(enabled: boolean) {
  return useQuery({
    queryKey: ['budget-lines-summary', 'dashboard', 'recent-updates'],
    enabled,
    queryFn: async (): Promise<RecentUpdate[]> => {
      const params = { limit: 5, sort: 'updated_at:DESC' };
      const res = await api.get<ServerListResponse<BudgetSummaryRow & { nature: NatureScope }>>('/budget-lines/summary', { params });
      return (res.data.items || []).map((row) => ({
        scope: row.nature,
        id: row.id,
        ref: row.item_number != null ? formatItemRef('budget', row.item_number) : row.id,
        name: row.product_name ?? '',
        at: row.updated_at || row.created_at || null,
      }));
    },
    staleTime: 60 * 1000,
  });
}

// Mini-reports: top items and top increases, both on the tenant's default column.
function getColumnValueFromRow(row: any, year: 'y' | 'yMinus1' | 'yPlus1', column: AmountColumnKey) {
  const slot = (row?.versions?.[year]) || {};
  const reporting = slot?.reporting || {};
  const totals = slot?.totals || {};
  const v = Number(reporting[column] ?? totals[column] ?? 0);
  return Number.isFinite(v) ? v : 0;
}

/**
 * This year's slot without an exchange rate for the line currency (the full row shape): its amount
 * stays in that currency, named and marked, never as a reporting amount. Null when it has a rate.
 */
function missingRateOfRow(row: any, column: AmountColumnKey, year: number): { currency: string; year: number } | null {
  const reporting = row?.versions?.y?.reporting;
  if (reporting?.fx_source !== 'missing' || reporting?.[column] != null) return null;
  const currency = reporting.currency || row?.currency;
  return currency ? { currency, year: row?.versions?.y?.year ?? year } : null;
}

function useTopItemsCurrentYear(scope: BudgetScope, enabled: boolean, column: AmountColumnKey, sort: string, limit: number = 5) {
  const Y = new Date().getFullYear();
  return useQuery({
    queryKey: ['budget-lines-summary', 'dashboard', 'top-items', scope, Y, column, limit],
    enabled,
    queryFn: async () => {
      const filters = scope === 'all' ? undefined : JSON.stringify({ nature: keepValues([scope]) });
      const params = { limit, sort, years: [Y - 1, Y].join(','), ...(filters ? { filters } : {}) };
      // A line without a rate sorts last, so it can miss this list. The totals name every such line.
      const [res, totals] = await Promise.all([
        api.get<ServerListResponse<BudgetSummaryRow & { nature: NatureScope }>>('/budget-lines/summary', { params }),
        api.get<{ fxMissing?: FxMissing[]; reportingCurrency?: string | null }>('/budget-lines/summary/totals', {
          params: { amounts: currentYearField(column), ...(filters ? { filters } : {}) },
        }),
      ]);
      const items = (res.data.items || []).map((row) => ({
        id: row.id,
        path: buildItemPath('budget', row.item_number != null ? formatItemRef('budget', row.item_number) : row.id),
        name: row.product_name || '\u2014',
        y: getColumnValueFromRow(row, 'y', column),
        yMinus1: getColumnValueFromRow(row, 'yMinus1', column),
        yMissingRate: missingRateOfRow(row, column, Y),
      }));
      const fxMissing = (totals.data?.fxMissing ?? []).filter((item) => item?.currency && item.year === Y);
      return { items, fxMissing, reportingCurrency: reportingCurrencyOf(totals.data) };
    },
    staleTime: 60 * 1000,
  });
}

/** Lines whose default column grew from Y-1 to Y, largest first, over every line of the type's window (one aggregate). */
function useTopIncreases(scope: BudgetScope, enabled: boolean, column: AmountColumnKey, columnReady: boolean, limit: number = 5) {
  const request = useMemo(() => {
    if (!columnReady) return null;
    const request = topIncreasesRequest('all', column, limit);
    if (scope !== 'all') request.query.filters = { nature: keepValues([scope]) };
    return request;
  }, [scope, column, columnReady, limit]);
  const query = useBudgetAggregate('all', request, { enabled });
  const items = useMemo(() => readTopIncreases(query.data).map((row) => ({
    ...row,
    name: row.name || '\u2014',
    // The line's reference; its id only when it has none (the page opens either).
    path: buildItemPath('budget', row.itemNumber != null ? formatItemRef('budget', row.itemNumber) : row.id),
  })), [query.data]);
  return { items, fxMissing: query.data?.fxMissing, reportingCurrency: reportingCurrencyOf(query.data), isLoading: enabled && (query.isLoading || !columnReady), isError: query.isError, refetch: query.refetch };
}

/** All / OPEX / CAPEX choice of a dashboard tile, remembered per tile; a type the user cannot read falls back to the default. */
function useTileScope(tile: string): [BudgetScope, (next: BudgetScope) => void] {
  const { hasLevel } = useAuth();
  const fallback = 'all';
  const storageKey = `kanap.dashboard.${tile}.scope`;
  const [stored, setStored] = useState<BudgetScope | null>(() => {
    try {
      const value = window.localStorage.getItem(storageKey);
      return value === 'all' || value === 'opex' || value === 'capex' ? value : null;
    } catch {
      return null;
    }
  });
  const scope = stored && hasLevel('budget', 'reader') ? stored : fallback;
  const setScope = useCallback((next: BudgetScope) => {
    setStored(next);
    try {
      window.localStorage.setItem(storageKey, next);
    } catch {
      // Remembering the choice is a convenience; the tile works without storage.
    }
  }, [storageKey]);
  return [scope, setScope];
}

type TopLinesMode = 'amount' | 'increase';

/** The Top lines ranking, by amount or by increase over last year, remembered in the browser. */
function useTopLinesMode(): [TopLinesMode, (next: TopLinesMode) => void] {
  const storageKey = 'kanap.dashboard.topLines.mode';
  const [mode, setMode] = useState<TopLinesMode>(() => {
    try {
      return window.localStorage.getItem(storageKey) === 'increase' ? 'increase' : 'amount';
    } catch {
      return 'amount';
    }
  });
  const choose = useCallback((next: TopLinesMode) => {
    setMode(next);
    try {
      window.localStorage.setItem(storageKey, next);
    } catch {
      // Remembering the choice is a convenience; the tile works without storage.
    }
  }, []);
  return [mode, choose];
}

/** The budget tiles: their name, as the customize menu lists them. */
export const BUDGET_TILE_TITLE_KEYS: Record<string, string> = {
  budget: 'dashboard.budgetSnapshot',
  'top-lines': 'dashboard.topItems',
  'recent-updates': 'dashboard.recentUpdates',
  hygiene: 'dashboard.dataHygiene',
  'my-budget': 'dashboard.myBudget.title',
  renewals: 'dashboard.nextRenewals',
  'cost-centers': 'dashboard.byCostCenter',
};

/** The home page's My tasks tile already lists the person's tasks. */
export const ON_HOME_PAGE_ALREADY = new Set(['my-tasks']);

function budgetTileAccess(canTasks: boolean, canContracts: boolean, canBudget: boolean) {
  return {
    anyBudget: canBudget || canContracts,
    canViewTile: (id: string) => (id === 'my-tasks' ? canTasks : id === 'renewals' ? canContracts : canBudget),
  };
}

/** Whether the person may read a budget tile: the tasks, the contracts, else the budget lines. */
export function useBudgetTileAccess() {
  const { hasLevel } = useAuth();
  return budgetTileAccess(hasLevel('tasks', 'reader'), hasLevel('contracts', 'reader'), hasLevel('budget', 'reader'));
}

/**
 * The budget section of the home page, from the person's budget tiles (`tiles`, saved or being
 * customized). `leading` comes first (the first steps, when the section heads the page). The Budget
 * tile takes two columns when it shows three amount columns or more.
 */
export default function BudgetSection({ tiles: tilesConfig, loading = false, leading, hideEmpty = false, perRow, editing }: {
  tiles: DashboardTileConfig[];
  loading?: boolean;
  leading?: React.ReactNode;
  hideEmpty?: boolean;
  perRow: number;
  editing?: { section: Pick<SectionEditing, 'hidden' | 'onToggleHidden'>; onChange: (tiles: DashboardTileConfig[]) => void } | null;
}) {
  const navigate = useNavigate();
  const { hasLevel, profile } = useAuth();
  const { t } = useTranslation('common');
  const locale = useLocale();
  const Y = new Date().getFullYear();

  const tileEnabled = (id: string) => !loading && tilesConfig.some((tile) => tile.id === id && tile.enabled);

  const mode = useTheme().palette.mode;
  // One right for both types of budget line (lot R).
  const canOpex = hasLevel('budget', 'reader');
  const canCapex = canOpex;
  const canTasks = hasLevel('tasks', 'reader');
  const canContracts = hasLevel('contracts', 'reader');
  const { data: myTasks, isLoading: tasksLoading } = useMyTasksSummary(profile?.id, canTasks && tileEnabled('my-tasks'));
  const { data: nextContract, isLoading: contractsLoading } = useNextContractRenewal(canContracts && tileEnabled('renewals'));
  const readableScopes = (['opex', 'capex'] as const).filter((scope) => (scope === 'opex' ? canOpex : canCapex));
  const scopeLabel = (scope: NatureScope) => t(`ops:operations.scope.${scope}`);
  const budgetColumns = useBudgetColumns();
  const defaultColumn = budgetColumns.defaultColumn;
  const snapshot = useBudgetSnapshot(canOpex && tileEnabled('budget'));

  // Next year's check names the default column: the checks wait for the setting.
  const checks = useMemo(() => (budgetColumns.ready ? hygieneChecks(defaultColumn.key) : null), [budgetColumns.ready, defaultColumn.key]);
  const hygieneByScope = {
    opex: useHygieneCounts('opex', checks, canOpex && tileEnabled('hygiene')),
    capex: useHygieneCounts('capex', checks, canCapex && tileEnabled('hygiene')),
  };
  const hygieneLoading = readableScopes.some((scope) => hygieneByScope[scope].isLoading);
  const hygieneError = readableScopes.some((scope) => hygieneByScope[scope].isError);
  // Every check at zero on every type: nothing to fix.
  const hygieneEmpty = readableScopes.every((scope) => Object.values(hygieneByScope[scope].data ?? {}).every((count) => !count));

  const { data: recentUpdates = [], isLoading: recentLoading } = useRecentUpdates(canOpex && tileEnabled('recent-updates'));

  const [topScope, setTopScope] = useTileScope('topItems');
  // Both tiles wait for the default column so the list is not fetched twice.
  const { data: topItemsResult, isLoading: topQueryLoading } = useTopItemsCurrentYear(
    topScope,
    readableScopes.length > 0 && tileEnabled('top-lines') && budgetColumns.ready,
    defaultColumn.key,
    budgetColumns.defaultSort,
    5,
  );
  const topItems = topItemsResult?.items;
  const topFxMissing = topItemsResult?.fxMissing;
  const topLoading = topQueryLoading || (readableScopes.length > 0 && !budgetColumns.ready);
  const [topMode, setTopMode] = useTopLinesMode();
  const { items: topIncreases, fxMissing: increasesFxMissing, reportingCurrency: increasesCurrency, isLoading: increasesLoading, isError: increasesError, refetch: refetchIncreases } = useTopIncreases(topScope, readableScopes.length > 0 && tileEnabled('top-lines') && topMode === 'increase', defaultColumn.key, budgetColumns.ready, 5);

  const [myBudgetScope, setMyBudgetScope] = useTileScope('myBudget');
  const myBudget = useMyBudget(myBudgetScope, profile, defaultColumn.key, readableScopes.length > 0 && tileEnabled('my-budget') && budgetColumns.ready);
  const myBudgetLoading = myBudget.isLoading || (readableScopes.length > 0 && !budgetColumns.ready);
  const [costCenterScope, setCostCenterScope] = useTileScope('byCostCenter');
  const costCenters = useCostCenterTotals(costCenterScope, defaultColumn.key, readableScopes.length > 0 && tileEnabled('cost-centers') && budgetColumns.ready);
  const costCentersLoading = costCenters.isLoading || (readableScopes.length > 0 && !budgetColumns.ready);
  const largestCostCenter = Math.max(0, ...costCenters.rows.map((r) => r.value));

  // The tiles on this year's default column name it under their title.
  const columnY = t('dashboard.columnY', { column: defaultColumn.label });

  const openTasks = myTasks?.total ?? 0;
  const taskItems = myTasks?.items || [];

  const upcomingRenewals = nextContract?.items || [];

  const snapshotSlots: readonly YearSlot[] = ['yMinus1', 'y', 'yPlus1'];
  const valuesFor = (slot: YearSlot, scope: 'opex' | 'capex' | 'all') => Object.fromEntries(budgetColumns.shown.map((column) => {
    const field = amountFieldKey(slot, column);
    return [column.key, snapshot.data?.totals[scope][field] ?? 0];
  })) as Record<AmountColumnKey, number>;
  // The three scopes stay loaded. The tile draws the total; the tooltip reads the two natures.
  const snapshotBySlot = snapshotSlots.map((slot) => ({
    slot,
    year: yearSlotLabel(t, slot, Y),
    opex: valuesFor(slot, 'opex'),
    capex: valuesFor(slot, 'capex'),
    total: valuesFor(slot, 'all'),
  }));
  // Keep a column if either nature has a value, even when the combined total is zero.
  const chosenColumns = tilesConfig.find((tile) => tile.id === 'budget')?.config.columns as AmountColumnKey[] | null | undefined;
  // The tile shows Y-1 to Y+1: the amounts left out of those years only.
  const snapshotYears = new Set(snapshotSlots.map((slot) => slotYear(slot, Y)));
  const snapshotFxMissing = (snapshot.data?.fxMissing ?? []).filter((entry) => snapshotYears.has(entry.year));
  const snapshotColumns = budgetColumns.shown.filter((column) => chosenColumns == null || chosenColumns.includes(column.key)).filter((column) => snapshotBySlot.some((row) => row.opex[column.key] !== 0 || row.capex[column.key] !== 0 || row.total[column.key] !== 0));

  const tiles: Record<string, React.ReactNode> = {
    'budget': (canOpex) ? (
          <DashboardTile
            icon="AccountBalanceWallet"
            isEmpty={snapshotColumns.length === 0}
            title={t('dashboard.budgetSnapshot')}
            currency={snapshot.data?.reportingCurrency ?? undefined}
            action={<Button size="small" onClick={() => navigate(listHref('all', {}))}>{t('buttons.view')}</Button>}
            isLoading={snapshot.isLoading || !budgetColumns.ready}
            isError={snapshot.isError}
            onRetry={snapshot.refetch}
          >
            {snapshotColumns.length === 0 ? (
              <Typography variant="body1" color="text.secondary">{t('labels.noData')}</Typography>
            ) : (
              <TableContainer>
                <Table size="small" sx={{ '& th, & td': { py: 0.75, whiteSpace: 'nowrap' } }}>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ fontWeight: 500 }}>{t('labels.year')}</TableCell>
                      {snapshotColumns.map((column) => (
                        <TableCell key={column.key} align="right" sx={{ fontWeight: 500, minWidth: 76 }}>{column.label}</TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {snapshotBySlot.map((row) => (
                      <TableRow key={row.slot}>
                        <TableCell>{row.year}</TableCell>
                        {snapshotColumns.map((column) => (
                          <TableCell key={column.key} align="right">
                            <Tooltip
                              describeChild
                              title={(
                                <Box component="span">
                                  <Box component="span" sx={{ display: 'block' }}>{scopeLabel('opex')} {formatThousandsAmount(row.opex[column.key], locale)}</Box>
                                  <Box component="span" sx={{ display: 'block' }}>{scopeLabel('capex')} {formatThousandsAmount(row.capex[column.key], locale)}</Box>
                                </Box>
                              )}
                            >
                              <Box component={RouterLink} to={listHref('all', {})} sx={ROW_LINK_SX}>
                                {formatThousandsAmount(row.total[column.key], locale)}
                              </Box>
                            </Tooltip>
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
            <FxMissingNotice items={snapshotFxMissing} sx={{ mt: 1 }} />
          </DashboardTile>
    ) : null,
    'hygiene': (readableScopes.length > 0) ? (
          <DashboardTile
            icon="ReportProblemOutlined"
            isEmpty={hygieneEmpty}
            title={t('dashboard.dataHygiene')}
            isLoading={hygieneLoading}
            isError={hygieneError}
            onRetry={() => readableScopes.forEach((scope) => { void hygieneByScope[scope].refetch(); })}
          >
            <Box sx={{ display: 'grid', gridTemplateColumns: `1fr repeat(${readableScopes.length}, 56px)`, columnGap: 1, rowGap: 0.5, alignItems: 'baseline', mt: 1 }}>
              <span />
              {readableScopes.map((scope) => (
                <Typography key={scope} sx={{ fontSize: 11, fontWeight: 500, color: 'kanap.text.secondary', textAlign: 'right' }}>{scopeLabel(scope)}</Typography>
              ))}
              {(checks ?? []).map((check) => {
                if (check.hideAtZero && readableScopes.every((scope) => !hygieneByScope[scope].data?.[check.key])) return null;
                // Next year's check names the tenant's default column.
                const name = check.key === 'noBudgetNextYear'
                  ? t('dashboard.hygiene.noBudgetNextYear', { column: defaultColumn.label })
                  : t(`dashboard.hygiene.${check.key}`);
                return (
                  <Fragment key={check.key}>
                    <Typography variant="body2">{name}</Typography>
                    {readableScopes.map((scope) => {
                      const count = hygieneByScope[scope].data?.[check.key] ?? 0;
                      const label = `${name}, ${scopeLabel(scope)}: ${count}`;
                      // A count opens the list filtered to exactly the lines it counts; none, nothing to open.
                      return count ? (
                        <Typography
                          key={scope}
                          component={RouterLink}
                          to={listHref(scope, check.filter)}
                          variant="body2"
                          aria-label={label}
                          sx={{ textAlign: 'right', fontWeight: 500, textDecoration: 'none', color: getDotColor(check.tone, mode), borderRadius: '5px', '&:hover': { bgcolor: 'kanap.bg.hover' } }}
                        >
                          {count}
                        </Typography>
                      ) : (
                        <Typography key={scope} variant="body2" aria-label={label} sx={{ textAlign: 'right', fontWeight: 500, color: 'text.secondary' }}>
                          {count}
                        </Typography>
                      );
                    })}
                  </Fragment>
                );
              })}
            </Box>
          </DashboardTile>
    ) : null,
    'my-budget': (readableScopes.length > 0) ? (
          <DashboardTile
            icon="VerifiedUser"
            isEmpty={myBudget.rows.every((r) => r.count === 0)}
            title={t('dashboard.myBudget.title')}
            subtitle={columnY}
            currency={myBudget.reportingCurrency ?? undefined}
            isLoading={myBudgetLoading}
            isError={myBudget.isError}
            onRetry={myBudget.refetch}
            action={<ItemScopeTabs allowAll value={myBudgetScope} onChange={setMyBudgetScope} />}
          >
            {myBudget.rows.every((r) => r.count === 0) ? (
              <Typography variant="body1" color="text.secondary" sx={{ mt: 1 }}>{t('dashboard.myBudget.none')}</Typography>
            ) : (
              <Stack spacing={0.5} sx={{ mt: 1 }}>
                {myBudget.rows.map((r) => {
                  const label = t(`dashboard.myBudget.roles.${r.role}`);
                  const lines = t('dashboard.myBudget.lineCount', { count: r.count });
                  const cells = (
                    <>
                      <Typography variant="body1" noWrap sx={{ flex: 1, color: 'inherit' }}>{label}</Typography>
                      <Typography variant="body2" sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{lines}</Typography>
                      <Typography variant="body1" sx={{ minWidth: 72, textAlign: 'right', color: 'inherit' }}>{formatThousandsAmount(r.value, locale)}</Typography>
                    </>
                  );
                  // No line in that role: plain text, nothing to open.
                  return r.count ? (
                    <Stack key={r.role} component={RouterLink} to={listHref(myBudgetScope, r.filter)} direction="row" spacing={1} alignItems="center" sx={ROW_LINK_SX}>
                      {cells}
                    </Stack>
                  ) : (
                    <Stack key={r.role} direction="row" spacing={1} alignItems="center" sx={{ color: 'text.secondary', mx: -0.5, px: 0.5 }}>
                      {cells}
                    </Stack>
                  );
                })}
                {/* The user's three largest lines, whatever the role */}
                {myBudget.topLines.length > 0 && (
                  <>
                    <Divider sx={{ my: 0.5 }} />
                    <Typography sx={{ fontSize: 11, fontWeight: 500, color: 'kanap.text.secondary' }}>{t('dashboard.myBudget.myLines')}</Typography>
                    {myBudget.topLines.map((line) => (
                      <Stack key={line.id} component={RouterLink} to={line.path} direction="row" spacing={1} alignItems="center" sx={ROW_LINK_SX}>
                        {line.ref && (
                          <Typography sx={{ fontFamily: 'monospace', fontSize: 11, color: 'kanap.text.secondary', whiteSpace: 'nowrap' }}>{line.ref}</Typography>
                        )}
                        <TextTooltip asChild title={line.name}><Typography variant="body1" noWrap sx={{ flex: 1, minWidth: 0 }}>{line.name}</Typography></TextTooltip>
                        <Typography variant="body1" sx={{ minWidth: 72, textAlign: 'right' }}>{formatThousandsAmount(line.value, locale)}</Typography>
                      </Stack>
                    ))}
                  </>
                )}
                <FxMissingNotice items={myBudget.fxMissing} sx={{ pt: 0.5 }} />
              </Stack>
            )}
          </DashboardTile>
    ) : null,
    'my-tasks': (canTasks) ? (
          <DashboardTile icon="Assignment" title={t('dashboard.myTasks')} isLoading={tasksLoading} isEmpty={taskItems.length === 0} action={<Button size="small" onClick={() => navigate('/portfolio/tasks?taskScope=my')}>{t('buttons.viewAll')}</Button>}>
            <Typography variant="h5">{openTasks}</Typography>
            <Stack spacing={0.5} sx={{ mt: 1.5 }}>
              {taskItems.map((tk) => {
                const due = tk.due_date ? new Date(tk.due_date) : null;
                const today = new Date();
                const overdue = due ? due < new Date(today.getFullYear(), today.getMonth(), today.getDate()) : false;
                return (
                  <Stack
                    key={tk.id}
                    component={RouterLink}
                    to={buildItemPath('task', tk.item_number != null ? formatItemRef('task', tk.item_number) : tk.id)}
                    direction="row"
                    spacing={1}
                    alignItems="center"
                    sx={ROW_LINK_SX}
                  >
                    <Typography variant="body2" sx={{ color: overdue ? getDotColor('error', mode) : 'text.secondary', fontWeight: 500, fontSize: '0.8125rem', whiteSpace: 'nowrap' }}>{formatShortDate(tk.due_date, locale, { empty: '\u2014' })}</Typography>
                    <Typography variant="body1" noWrap sx={{ flex: 1 }}>{tk.title || t('labels.task')}</Typography>
                  </Stack>
                );
              })}
              {(!tasksLoading && taskItems.length === 0) && (
                <Typography variant="body1" color="text.secondary">{t('dashboard.tiles.noTasksAssigned')}</Typography>
              )}
            </Stack>
          </DashboardTile>
    ) : null,
    'renewals': (canContracts) ? (
          <DashboardTile icon="EventAvailable" title={t('dashboard.nextRenewals')} isLoading={contractsLoading} isEmpty={upcomingRenewals.length === 0} action={<Button size="small" onClick={() => navigate('/ops/contracts')}>{t('buttons.viewAll')}</Button>}>
            <Stack spacing={0.5}>
              {upcomingRenewals.map((r) => (
                <Stack key={r.id} component={RouterLink} to={`/ops/contracts/${itemAddress('contract', r)}`} direction="row" spacing={1} alignItems="center" sx={ROW_LINK_SX}>
                  <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500, fontSize: '0.8125rem', whiteSpace: 'nowrap' }}>{formatShortDate(r.next_due_date, locale, { empty: '\u2014' })}</Typography>
                  <Typography variant="body1" noWrap sx={{ flex: 1 }}>{r.name}</Typography>
                </Stack>
              ))}
              {upcomingRenewals.length === 0 && (
                <Typography variant="body1" color="text.secondary">{t('dashboard.noUpcomingRenewals')}</Typography>
              )}
            </Stack>
          </DashboardTile>
    ) : null,
    'top-lines': (readableScopes.length > 0) ? (
          <DashboardTile
            icon="Leaderboard"
            // Empty when the type has no line: the ranking by increase is a view of the same lines.
            isEmpty={(topItems?.length || 0) === 0}
            title={t('dashboard.topItems')}
            subtitle={topMode === 'increase' ? t('dashboard.columnYvsYminus1', { column: defaultColumn.label }) : columnY}
            currency={(topMode === 'increase' ? increasesCurrency : topItemsResult?.reportingCurrency) ?? undefined}
            isLoading={topLoading}
            isError={topMode === 'increase' && increasesError}
            onRetry={refetchIncreases}
            action={(
              <Stack direction="row" alignItems="center">
                <ItemScopeTabs allowAll value={topScope} onChange={setTopScope} />
                <Button size="small" onClick={() => navigate(topMode === 'increase' ? `/ops/reports/opex-delta?scope=${topScope}` : `/ops/reports/top-opex?scope=${topScope}`)}>{t('buttons.open')}</Button>
              </Stack>
            )}
          >
            <Tabs
              value={topMode}
              onChange={(_, next: TopLinesMode) => setTopMode(next)}
              aria-label={t('dashboard.topLinesMode.label')}
              sx={[textTabsSx, { mt: 0.5 }]}
            >
              <Tab value="amount" label={t('dashboard.topLinesMode.amount')} sx={textTabSx(topMode === 'amount')} />
              <Tab value="increase" label={t('dashboard.topLinesMode.increase')} sx={textTabSx(topMode === 'increase')} />
            </Tabs>
            {topMode === 'increase' ? (
              <Stack spacing={0.5} sx={{ mt: 1 }}>
                {increasesLoading ? null : topIncreases.map((r) => (
                  <Stack key={r.id} component={RouterLink} to={r.path} direction="row" spacing={1} alignItems="center" sx={ROW_LINK_SX}>
                    <Typography variant="body1" noWrap sx={{ flex: 1 }}>{r.name}</Typography>
                    <Typography variant="body1" sx={{ minWidth: 90, textAlign: 'right' }}>+{formatCompactAmount(r.delta, locale)}</Typography>
                  </Stack>
                ))}
                {!increasesLoading && topIncreases.length === 0 && (
                  <Typography variant="body1" color="text.secondary">{t('dashboard.noIncreases')}</Typography>
                )}
                <FxMissingNotice items={increasesFxMissing} sx={{ pt: 0.5 }} />
              </Stack>
            ) : (
              <Stack spacing={0.5} sx={{ mt: 1 }}>
                {(topItems || []).map((r) => (
                  <Stack key={r.id} component={RouterLink} to={r.path} direction="row" spacing={1} alignItems="center" sx={ROW_LINK_SX}>
                    <Typography variant="body1" noWrap sx={{ flex: 1 }}>{r.name}</Typography>
                    {r.yMissingRate ? (
                      // No exchange rate this year: the amount in the line currency, marked.
                      <Stack direction="row" alignItems="center" spacing={0.5} sx={{ minWidth: 90, justifyContent: 'flex-end' }}>
                        <Typography variant="body1" sx={{ color: 'kanap.text.secondary', whiteSpace: 'nowrap' }}>
                          {t('ops:shared.fxMissing.localAmount', { amount: formatThousandsAmount(r.y, locale), currency: r.yMissingRate.currency })}
                        </Typography>
                        <FxMissingMark currency={r.yMissingRate.currency} year={r.yMissingRate.year} />
                      </Stack>
                    ) : (
                      <Typography variant="body1" sx={{ minWidth: 90, textAlign: 'right' }}>{formatThousandsAmount(r.y, locale)}</Typography>
                    )}
                  </Stack>
                ))}
                {(topItems?.length || 0) === 0 && (
                  <Typography variant="body1" color="text.secondary">{t('labels.noData')}</Typography>
                )}
                <FxMissingNotice items={topFxMissing} sx={{ pt: 0.5 }} />
              </Stack>
            )}
          </DashboardTile>
    ) : null,
    'cost-centers': (readableScopes.length > 0) ? (
          <DashboardTile
            icon="Groups"
            isEmpty={costCenters.rows.length === 0}
            title={t('dashboard.byCostCenter')}
            subtitle={columnY}
            currency={costCenters.reportingCurrency ?? undefined}
            isLoading={costCentersLoading}
            isError={costCenters.isError}
            onRetry={costCenters.refetch}
            action={<ItemScopeTabs allowAll value={costCenterScope} onChange={setCostCenterScope} />}
          >
            <Stack spacing={0.5} sx={{ mt: 1 }}>
              {costCenters.rows.map((r) => (
                <Stack
                  key={r.label ?? ''}
                  component={RouterLink}
                  to={listHref(costCenterScope, { cost_center_label: keepValues([r.label]) })}
                  direction="row"
                  spacing={1}
                  alignItems="center"
                  sx={ROW_LINK_SX}
                >
                  <TextTooltip asChild title={r.label ?? undefined}>
                    <Typography variant="body1" noWrap sx={{ flex: '0 1 45%', minWidth: 0, color: r.label ? 'inherit' : 'text.secondary' }}>
                      {r.label ?? t('dashboard.noCostCenter')}
                    </Typography>
                  </TextTooltip>
                  <Box sx={{ flex: 1, minWidth: 24, height: 4, borderRadius: '2px', bgcolor: 'kanap.sliderTrack', overflow: 'hidden' }}>
                    <Box sx={{ height: '100%', borderRadius: '2px', bgcolor: 'kanap.teal', width: `${largestCostCenter > 0 ? (r.value / largestCostCenter) * 100 : 0}%` }} />
                  </Box>
                  <Typography variant="body1" sx={{ minWidth: 72, textAlign: 'right' }}>{formatThousandsAmount(r.value, locale)}</Typography>
                </Stack>
              ))}
              {costCenters.rows.length === 0 && (
                <Typography variant="body1" color="text.secondary">{t('labels.noData')}</Typography>
              )}
              <FxMissingNotice items={costCenters.fxMissing} sx={{ pt: 0.5 }} />
            </Stack>
          </DashboardTile>
    ) : null,
    'recent-updates': (readableScopes.length > 0) ? (
          <DashboardTile icon="Update" title={t('dashboard.recentUpdates')} isLoading={recentLoading} isEmpty={recentUpdates.length === 0}>
            <Stack spacing={0.5} sx={{ mt: 1 }}>
              {recentUpdates.map((r) => (
                <Stack
                  key={`${r.scope}-${r.id}`}
                  component={RouterLink}
                  to={buildItemPath('budget', r.ref)}
                  direction="row"
                  spacing={1}
                  alignItems="center"
                  sx={ROW_LINK_SX}
                >
                  <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500, fontSize: '0.8125rem', whiteSpace: 'nowrap' }}>{formatShortInstantDate(r.at, locale, { empty: '\u2014' })}</Typography>
                  <Typography sx={{ fontFamily: 'monospace', fontSize: 11, color: 'kanap.text.tertiary' }}>{r.ref.startsWith('BL-') ? r.ref : ''}</Typography>
                  <Typography variant="body1" noWrap sx={{ flex: 1 }}>{r.name}</Typography>
                  <Typography sx={{ fontSize: 11, color: 'kanap.text.tertiary', whiteSpace: 'nowrap' }}>{scopeLabel(r.scope)}</Typography>
                </Stack>
              ))}
              {recentUpdates.length === 0 && (
                <Typography variant="body1" color="text.secondary">{t('dashboard.noRecentUpdates')}</Typography>
              )}
            </Stack>
          </DashboardTile>
    ) : null,
  };

  // The Budget tile's amount columns, as the person chose them: three or more take two columns.
  const budgetSpan = budgetColumns.shown.filter((column) => chosenColumns == null || chosenColumns.includes(column.key)).length <= 2 ? 1 : 2;
  const setChosenColumns = (value: string[] | null) => editing?.onChange(tilesConfig.map((tile) => (tile.id === 'budget' ? { ...tile, config: { ...tile.config, columns: value } } : tile)));
  const selectedColumns = budgetColumns.shown.filter((column) => chosenColumns == null || chosenColumns.includes(column.key));
  const columnOptions = (
    <Box>
      <Typography variant="caption" sx={{ color: 'kanap.text.tertiary', fontSize: 12 }}>{t('dashboard.budgetSettings.columns')}</Typography>
      <FormControlLabel
        sx={{ display: 'flex' }}
        control={<Checkbox size="small" checked={chosenColumns == null} onChange={(event) => setChosenColumns(event.target.checked ? null : budgetColumns.shown.map((column) => column.key))} />}
        label={<Typography variant="body2">{t('dashboard.budgetSettings.tenantColumns')}</Typography>}
      />
      {budgetColumns.shown.map((column) => {
        const checked = selectedColumns.some((entry) => entry.key === column.key);
        return (
          <FormControlLabel
            key={column.key}
            sx={{ display: 'flex' }}
            label={<Typography variant="body2">{column.label}</Typography>}
            control={(
              <Checkbox
                size="small"
                checked={checked}
                // At least one column: the last one stays.
                disabled={chosenColumns == null || (checked && selectedColumns.length === 1)}
                onChange={(event) => setChosenColumns(event.target.checked
                  ? [...selectedColumns.map((entry) => entry.key), column.key]
                  : selectedColumns.filter((entry) => entry.key !== column.key).map((entry) => entry.key))}
              />
            )}
          />
        );
      })}
    </Box>
  );

  // Nothing before the person's settings: the defaults would flash first.
  const shownTiles = (loading ? [] : tilesConfig)
    .filter((tile) => tile.enabled && !ON_HOME_PAGE_ALREADY.has(tile.id) && tiles[tile.id])
    .slice()
    .sort((a, b) => a.order - b.order);
  const entries: SectionEntry[] = [
    ...(leading ? [{ id: 'first-steps', node: leading, fixed: true }] : []),
    ...shownTiles.map((tile) => ({
      id: tile.id,
      node: tiles[tile.id],
      span: tile.id === 'budget' ? budgetSpan : 1,
      options: tile.id === 'budget' && budgetColumns.shown.length > 1 ? columnOptions : undefined,
    })),
  ];
  // Nothing of the budget for this person: no section at all.
  if (!canOpex && !canContracts) return null;

  const { canViewTile } = budgetTileAccess(canTasks, canContracts, canOpex);
  return (
    <TileSection
      id="budget"
      title={t('nav:workspaces.budgetManagement')}
      entries={entries}
      perRow={perRow}
      hideEmpty={hideEmpty}
      editing={editing ? {
        ...editing.section,
        ...editTileList(tilesConfig, editing.onChange, (id) => !ON_HOME_PAGE_ALREADY.has(id) && !!BUDGET_TILE_TITLE_KEYS[id] && canViewTile(id), (id) => t(BUDGET_TILE_TITLE_KEYS[id])),
      } : null}
    />
  );
}
