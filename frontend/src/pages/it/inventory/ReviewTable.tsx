import React from 'react';
import { Box, Button, Checkbox, IconButton, Link } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import BlockIcon from '@mui/icons-material/Block';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import { useTranslation } from 'react-i18next';
import { visuallyHiddenSx } from '../../../components/design/FieldLabel';
import InfoHint from '../../../components/workspace/InfoHint';
import TextTooltip from '../../../components/workspace/TextTooltip';
import { MONO_FONT_FAMILY } from '../../../config/ThemeContext';
import { K } from './inventoryText';

/** The gestures a row offers. All wait for Apply, except `retire`, which writes at once and says so. */
export type ReviewAction = 'accept' | 'choose' | 'set_aside' | 'take_back' | 'retire';

/** A line of an inventory, whatever its source: what was seen, what it would become, and why. */
export type ReviewRow = {
  key: string;
  name: string;
  /** The object in its source, on a source that has an address for it. */
  href?: string;
  /** Under the name: the version, the publisher, the system. */
  source?: React.ReactNode;
  proposal: React.ReactNode;
  reason: React.ReactNode;
  servers?: React.ReactNode;
  vulnerabilities?: React.ReactNode;
  actions: readonly ReviewAction[];
  /** Kad settled it while the person was reading: it keeps its place, without its gestures. */
  settled?: boolean;
};

export type ReviewSection = {
  key: string;
  /** Empty when what holds the list has said it. */
  label: string;
  hint?: string;
  /** Where to go from here, beside the label. */
  action?: React.ReactNode;
  rows: readonly ReviewRow[];
  total: number;
  page: number;
  limit: number;
  onPage: (page: number) => void;
};

export type ReviewSort = 'name' | 'servers' | 'vulnerabilities';

const COLUMNS = ['source', 'proposal', 'reason', 'servers', 'vulnerabilities'] as const;
export type ReviewColumn = (typeof COLUMNS)[number];
const WIDTHS: Partial<Record<ReviewColumn, string | number>> = { source: '26%', proposal: '19%', servers: 84, vulnerabilities: 120 };

export const reviewTableSx = (theme: Theme) => ({
  overflowX: 'auto',
  border: `1px solid ${theme.palette.kanap.border.default}`,
  borderRadius: '8px',
  bgcolor: theme.palette.kanap.bg.primary,
  '& table': { width: '100%', minWidth: 980, borderCollapse: 'collapse', tableLayout: 'fixed' },
  '& th': {
    p: '7px 10px', textAlign: 'left', whiteSpace: 'nowrap', fontSize: 12, fontWeight: 500,
    color: theme.palette.kanap.text.tertiary, borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
  },
  '& td': {
    p: '8px 10px', verticalAlign: 'top', fontSize: 13, lineHeight: 1.45, overflowWrap: 'anywhere',
    color: theme.palette.kanap.text.primary, borderBottom: `1px solid ${theme.palette.kanap.border.soft}`,
  },
  '& tbody:last-of-type tr:last-of-type td': { borderBottom: 0 },
  '& .r': { textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
  '& .quiet': { color: theme.palette.kanap.text.tertiary, fontSize: 12 },
  '& .why': { color: theme.palette.kanap.text.secondary },
  '& .mono': { fontFamily: MONO_FONT_FAMILY, fontSize: 12, color: theme.palette.kanap.text.secondary },
  '& tr.section td': {
    p: '6px 10px', fontSize: 12, fontWeight: 500, color: theme.palette.kanap.text.secondary, bgcolor: theme.palette.kanap.bg.drawer,
  },
  '& tr.row:hover td': { bgcolor: theme.palette.kanap.bg.hover },
  // The bar of a selection stays above the rows: the arrows stop below it.
  '& tr.row': { scrollMarginTop: '46px' },
  '& tr.row:focus': { outline: 'none' },
  '& tr.row[aria-current="true"] td': { bgcolor: theme.palette.kanap.bg.hover },
  '& tr.row[aria-current="true"] td:first-of-type': { boxShadow: `inset 2px 0 ${theme.palette.kanap.teal}` },
  '& tr.settled td': { color: theme.palette.kanap.text.tertiary },
});

const iconButtonSx = { width: 28, height: 26, borderRadius: '6px', color: 'kanap.text.secondary', '& svg': { fontSize: 17 } } as const;
const nameButtonSx = {
  p: 0, border: 0, bgcolor: 'transparent', font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer',
  overflowWrap: 'anywhere', '&:hover': { textDecoration: 'underline' },
} as const;

/** The two arrows of a list read page by page, and where the page stands. Nothing on a single page. */
export function Pager({ page, limit, total, onPage }: { page: number; limit: number; total: number; onPage: (page: number) => void }) {
  const { t } = useTranslation('it');
  if (total <= limit) return null;
  const last = Math.ceil(total / limit);
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.5, fontSize: 12, fontWeight: 400, color: 'kanap.text.tertiary' }}>
      <span>{t(`${K}pager.range`, { from: (page - 1) * limit + 1, to: Math.min(page * limit, total), total })}</span>
      <IconButton size="small" aria-label={t(`${K}pager.previous`)} disabled={page <= 1} onClick={() => onPage(page - 1)} sx={iconButtonSx}>
        <ChevronLeftIcon />
      </IconButton>
      <IconButton size="small" aria-label={t(`${K}pager.next`)} disabled={page >= last} onClick={() => onPage(page + 1)} sx={iconButtonSx}>
        <ChevronRightIcon />
      </IconButton>
    </Box>
  );
}

function RowActions({ row, onAction }: { row: ReviewRow; onAction: (action: ReviewAction, key: string) => void }) {
  const { t } = useTranslation('it');
  const icon = (action: ReviewAction, label: string, name: string, Icon: typeof BlockIcon) => (
    <TextTooltip asChild title={label}>
      <IconButton size="small" aria-label={name} onClick={() => onAction(action, row.key)} sx={iconButtonSx}><Icon /></IconButton>
    </TextTooltip>
  );
  return (
    <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 0.5 }}>
      {row.actions.includes('accept') && (
        <Button variant="action" size="small" aria-label={t(`${K}actions.acceptRow`, { name: row.name })} onClick={() => onAction('accept', row.key)}>
          {t(`${K}actions.accept`)}
        </Button>
      )}
      {row.actions.includes('take_back') && (
        <Button variant="action" size="small" aria-label={t(`${K}actions.takeBackRow`, { name: row.name })} onClick={() => onAction('take_back', row.key)}>
          {t(`${K}actions.takeBack`)}
        </Button>
      )}
      {row.actions.includes('retire') && (
        <Button variant="action-danger" size="small" aria-label={t(`${K}actions.retireRow`, { name: row.name })} onClick={() => onAction('retire', row.key)}>
          {t(`${K}actions.retire`)}
        </Button>
      )}
      {/* Nothing to accept: choosing is the way on. */}
      {row.actions.includes('choose') && !row.actions.includes('accept') && !row.actions.includes('take_back') && (
        <Button variant="action" size="small" aria-label={t(`${K}actions.chooseRow`, { name: row.name })} onClick={() => onAction('choose', row.key)}>
          {t(`${K}actions.chooseSelected`)}
        </Button>
      )}
      {row.actions.includes('choose') && (row.actions.includes('accept') || row.actions.includes('take_back')) && icon('choose', t(`${K}actions.choose`), t(`${K}actions.chooseRow`, { name: row.name }), SwapHorizIcon)}
      {row.actions.includes('set_aside') && icon('set_aside', t(`${K}actions.setAside`), t(`${K}actions.setAsideRow`, { name: row.name }), BlockIcon)}
    </Box>
  );
}

const Row = React.memo(function Row({ row, current, selected, columns, onCurrent, onSelect, onOpen, onAction }: {
  row: ReviewRow;
  current: boolean;
  selected: boolean;
  columns: readonly ReviewColumn[];
  onCurrent: (key: string) => void;
  onSelect: (key: string, selected: boolean) => void;
  onOpen?: (key: string) => void;
  onAction: (action: ReviewAction, key: string) => void;
}) {
  const { t } = useTranslation('it');
  return (
    <tr
      className={row.settled ? 'row settled' : 'row'}
      data-row={row.key}
      aria-current={current || undefined}
      tabIndex={-1}
      onClick={() => onCurrent(row.key)}
    >
      <td>
        {!row.settled && row.actions.length > 0 && (
          <Checkbox
            size="small"
            checked={selected}
            onChange={(event) => onSelect(row.key, event.target.checked)}
            inputProps={{ 'aria-label': t(`${K}actions.selectRow`, { name: row.name }) }}
            sx={{ p: 0, '& svg': { fontSize: 18 } }}
          />
        )}
      </td>
      <td>
        {onOpen ? (
          <Box component="button" type="button" aria-label={t(`${K}actions.details`, { name: row.name })} onClick={() => onOpen(row.key)} sx={nameButtonSx}>
            {row.name}
          </Box>
        ) : row.href ? <Link href={row.href} target="_blank" rel="noopener noreferrer" underline="hover" color="inherit">{row.name}</Link> : row.name}
        {row.source}
      </td>
      {columns.includes('proposal') && <td>{row.proposal}</td>}
      {columns.includes('reason') && <td className="why">{row.reason}</td>}
      {columns.includes('servers') && <td className="r">{row.servers}</td>}
      {columns.includes('vulnerabilities') && <td className="r">{row.vulnerabilities}</td>}
      <td>{!row.settled && <RowActions row={row} onAction={onAction} />}</td>
    </tr>
  );
});

/**
 * The review of an inventory: one table, a section per kind of thing seen, each read page by page.
 * It knows nothing of the source: the page gives the rows, their words and their gestures.
 */
export default function ReviewTable({
  sections, sort, direction, onSort, current, onCurrent, selected, onSelect, onSelectAll, onOpen, onAction, columns = COLUMNS, ariaLabel,
}: {
  sections: readonly ReviewSection[];
  sort?: ReviewSort;
  direction?: 'asc' | 'desc';
  /** Absent on lists that have one order. */
  onSort?: (sort: ReviewSort) => void;
  current: string | null;
  onCurrent: (key: string) => void;
  selected: { has: (key: string) => boolean };
  onSelect: (key: string, selected: boolean) => void;
  onSelectAll: (keys: string[], selected: boolean) => void;
  onOpen?: (key: string) => void;
  onAction: (action: ReviewAction, key: string) => void;
  /** The columns shown, in their usual order. A new list on every render would draw every row again. */
  columns?: readonly ReviewColumn[];
  ariaLabel: string;
}) {
  const { t } = useTranslation('it');
  const shown = sections.filter((section) => section.rows.length > 0);
  const keys = shown.flatMap((section) => section.rows.filter((row) => !row.settled && row.actions.length > 0).map((row) => row.key));
  const chosen = keys.filter((key) => selected.has(key)).length;
  const sortOf = (column: ReviewColumn): ReviewSort | null => (
    column === 'source' ? 'name' : column === 'servers' || column === 'vulnerabilities' ? column : null
  );
  return (
    <Box sx={reviewTableSx}>
      <table aria-label={ariaLabel}>
        <colgroup>
          <col style={{ width: 40 }} />
          {columns.map((column) => <col key={column} style={{ width: columns.includes('reason') || column !== 'source' ? WIDTHS[column] : undefined }} />)}
          <col style={{ width: 158 }} />
        </colgroup>
        <thead>
          <tr>
            <th>
              <Checkbox
                size="small"
                checked={keys.length > 0 && chosen === keys.length}
                indeterminate={chosen > 0 && chosen < keys.length}
                onChange={(event) => onSelectAll(keys, event.target.checked)}
                inputProps={{ 'aria-label': t(`${K}columns.select`) }}
                sx={{ p: 0, '& svg': { fontSize: 18 } }}
              />
            </th>
            {columns.map((column) => {
              const by = onSort ? sortOf(column) : null;
              const Arrow = direction === 'asc' ? ArrowUpwardIcon : ArrowDownwardIcon;
              return (
                <th
                  key={column}
                  className={column === 'servers' || column === 'vulnerabilities' ? 'r' : undefined}
                  aria-sort={by && by === sort ? (direction === 'asc' ? 'ascending' : 'descending') : undefined}
                >
                  {by ? (
                    <Box
                      component="button"
                      type="button"
                      onClick={() => onSort?.(by)}
                      sx={{ p: 0, border: 0, bgcolor: 'transparent', font: 'inherit', color: 'inherit', cursor: 'pointer', '&:hover': { color: 'kanap.text.primary' } }}
                    >
                      {t(`${K}columns.${column}`)}
                      {by === sort && <Arrow aria-hidden sx={{ fontSize: 12, ml: 0.25, verticalAlign: 'text-bottom' }} />}
                    </Box>
                  ) : t(`${K}columns.${column}`)}
                </th>
              );
            })}
            <th className="r"><Box component="span" sx={visuallyHiddenSx}>{t(`${K}columns.actions`)}</Box></th>
          </tr>
        </thead>
        {shown.map((section) => (
          <tbody key={section.key}>
            {section.label && <tr className="section"><td colSpan={columns.length + 2}>
              {section.label}
              {section.hint && <Box component="span" sx={{ ml: 0.5, '& svg': { verticalAlign: '-2px' } }}><InfoHint text={section.hint} /></Box>}
              {section.action && <Box component="span" sx={{ ml: 1.5 }}>{section.action}</Box>}
            </td></tr>}
            {section.rows.map((row) => (
              <Row
                key={row.key}
                row={row}
                current={row.key === current}
                selected={selected.has(row.key)}
                columns={columns}
                onCurrent={onCurrent}
                onSelect={onSelect}
                onOpen={onOpen}
                onAction={onAction}
              />
            ))}
            {section.total > section.limit && (
              <tr className="pager">
                <td colSpan={columns.length + 2}>
                  <Pager page={section.page} limit={section.limit} total={section.total} onPage={section.onPage} />
                </td>
              </tr>
            )}
          </tbody>
        ))}
      </table>
    </Box>
  );
}
