import React from 'react';
import { Box, Checkbox, FormControlLabel, IconButton, MenuItem, Select, TextField, Tooltip, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import api from '../../../api';
import KanapDialog from '../../../components/design/KanapDialog';
import InfoHint from '../../../components/workspace/InfoHint';
import RelationAddPicker from '../../../components/workspace/RelationAddPicker';
import { RelationRef, RelationsEmpty, RelationsSection } from '../../../components/workspace/RelationsTable';
import { DASH, pathOf, refOf } from '../../../components/workspace/relations/helpers';
import NoBudgetLines from '../../../components/workspace/relations/NoBudgetLines';
import { searchBudgetLines } from '../../../components/workspace/relations/sections';
import { formatAmount, formatDecimal } from '../../../i18n/formatters';
import { useLocale } from '../../../i18n/useLocale';
import { viewerTimeZone } from '../../../lib/viewerTimeZone';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { parseAmount } from '../../contracts/contractForm';
import { effortTabSx } from './project/effortTabSx';
import { portfolioRelationsKey } from './portfolioRelations';
import { yearsWithoutAmount } from './projectCostRows';
import { COSTS_QUERY_KEY, personName, type CostDayRate, type CostLine, type CostLineYear, type RecordCosts } from './costsTypes';

/** A percentage as the tab shows it ("12.5%", "12,5 %"). */
export function percentText(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(value / 100);
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** The share entered for the year itself; null when it has none, or takes an earlier year's. */
const ownShare = (entry: CostLineYear) => (entry.share_from === undefined ? entry.share : null);

/** The value of the rate list for the cost of the contributor profile. */
const CARD_RATE = '';

/** Where the label goes in the sentence of a row of the rate list, to draw it apart from its price. */
const LABEL_MARK = '\u0001';
/** A row of the rate list on one line: the label shrinks, the rest keeps its width. */
const rateRowSx = { display: 'flex', alignItems: 'baseline', minWidth: 0, maxWidth: '100%' } as const;
const clippedSx = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;
const wholeSx = { flexShrink: 0, whiteSpace: 'pre' } as const;

/** The row a stored choice names among the rows offered: its key, else its label (a year entered by hand). */
function offeredRow(rows: readonly CostDayRate[], choice: { row_key: string; label: string }): CostDayRate | null {
  const label = choice.label.trim().toLowerCase();
  return rows.find((row) => row.row_key === choice.row_key)
    ?? (label ? rows.find((row) => row.label.trim().toLowerCase() === label) ?? null : null);
}

/** The warning of an amount without an exchange rate: the icon alone, its sentence in a tooltip and as its name. */
export function FxMissingMark({ text }: { text: string }) {
  return (
    <Tooltip title={text} placement="top">
      <WarningAmberOutlinedIcon tabIndex={0} role="img" aria-hidden={false} aria-label={text} className="kanap-cost-missing" />
    </Tooltip>
  );
}

/** Beside a line without an amount in the years counted: why it shows 0. */
export function NoAmountHint({ line }: { line: CostLine }) {
  const { t } = useTranslation('portfolio');
  const years = yearsWithoutAmount(line);
  return years ? <InfoHint text={t('portfolio:workspace.costs.lines.noAmount', { years })} placement="right" /> : null;
}

type Props = {
  kind: 'projects' | 'requests';
  id: string;
  data: RecordCosts;
  year: number;
  /** The column read, in the reader's words. */
  columnLabel: string;
  canWrite: boolean;
  /** Linking and unlinking also need a read of the budget (D7). */
  canLink: boolean;
  /** A read of the budget: a line's reference and name open its page. */
  canOpenLines: boolean;
  /** Who covers what, by user id: the names of the team. */
  teamNames: Map<string, string>;
  typeName: (typeId: string | null) => string;
  onError: (message: string | null) => void;
};

export function useCostLinesActions({ kind, id, data, columnLabel, typeName, onError }: Pick<Props, 'kind' | 'id' | 'data' | 'columnLabel' | 'typeName' | 'onError'>) {
  const { t } = useTranslation(['portfolio', 'common', 'ops']);
  const queryClient = useQueryClient();
  const [picker, setPicker] = React.useState<HTMLElement | null>(null);
  const [editing, setEditing] = React.useState<CostLine | null>(null);
  const base = `/portfolio/${kind}/${id}/costs/lines`;

  const refresh = async (relations: boolean) => {
    await queryClient.invalidateQueries({ queryKey: COSTS_QUERY_KEY });
    // The link is the Relations tab's: its list and its count follow.
    if (relations) await queryClient.invalidateQueries({ queryKey: portfolioRelationsKey(kind === 'projects' ? 'project' : 'request', id) });
  };
  const write = async (gesture: () => Promise<unknown>) => {
    onError(null);
    try {
      await gesture();
    } catch (error) {
      onError(getApiErrorMessage(error, t, t('portfolio:workspace.costs.writeFailed')));
    }
    await refresh(true);
  };

  const unlink = (line: CostLine) => write(() => api.delete(`${base}/${line.id}`));
  const dialogs = (
    <>
      {picker && (
        <RelationAddPicker
          anchorEl={picker}
          searchKey={`costs-lines-${id}`}
          search={searchBudgetLines(t)}
          readError={(error) => (error as { response?: { status?: number } })?.response?.status === 403
            ? t('portfolio:workspace.costs.lines.denied') : t('portfolio:workspace.costs.loadError')}
          emptyList={<NoBudgetLines owner={{ kind: kind === 'projects' ? 'project-costs' : 'request-costs', id }} />}
          excludeIds={new Set(data.lines.map((line) => line.id))}
          placeholder={t('common:selects.searchBudgetLines')}
          ariaLabel={t('portfolio:workspace.costs.lines.link')}
          onPick={(option) => {
            setPicker(null);
            void write(() => api.post(base, { id: option.id }));
          }}
          onClose={() => setPicker(null)}
        />
      )}
      {editing && (
        <LineShareDialog
          kind={kind}
          base={base}
          line={editing}
          data={data}
          columnLabel={columnLabel}
          typeName={typeName}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await refresh(false);
          }}
        />
      )}
    </>
  );
  return { editing, setEditing, picker, setPicker, unlink, dialogs };
}

/**
 * The budget lines of the costs, for the year shown: the line's amount in the column read, its share
 * in percent and in amount, the cost kept. The lines outside the reader's access on one row (E3-5).
 * A member of the costs changes a linked line's share (and, on a project, the members it covers) in a
 * dialog; with a read of the budget, links and unlinks a line.
 */
export default function CostLinesSection({ kind, id, data, year, columnLabel, canWrite, canLink, canOpenLines, teamNames, typeName, onError }: Props) {
  const { t } = useTranslation(['portfolio', 'common']);
  const locale = useLocale();
  const { setEditing, picker, setPicker, unlink, dialogs } = useCostLinesActions({ kind, id, data, columnLabel, typeName, onError });
  const amount = (value: number) => formatAmount(value, locale);
  const hidden = data.hidden_lines;
  const hiddenYear = hidden?.years.find((entry) => entry.year === year);
  const empty = data.lines.length === 0 && !hidden;
  return (
    <RelationsSection
      title={t('portfolio:workspace.costs.lines.title')}
      onAdd={canLink ? setPicker : undefined}
      adding={!!picker}
      addLabel={t('portfolio:workspace.costs.lines.link')}
    >
      {empty ? (
        <RelationsEmpty>{t('portfolio:workspace.costs.lines.empty')}</RelationsEmpty>
      ) : (
        <table className="kanap-table">
          <thead>
            <tr>
              <th>{t('portfolio:workspace.costs.lines.columns.ref')}</th>
              <th>{t('portfolio:workspace.costs.lines.columns.name')}</th>
              <th className="r">{t('portfolio:workspace.costs.lines.columns.line', { column: columnLabel, year })}</th>
              <th className="r">{t('portfolio:workspace.costs.lines.columns.share')}</th>
              <th className="r">{t('portfolio:workspace.costs.lines.columns.cost')}</th>
              {canWrite && <th aria-hidden />}
            </tr>
          </thead>
          <tbody>
            {data.lines.map((line) => {
              const entry = line.years.find((candidate) => candidate.year === year);
              const covers = (line.covered_user_ids ?? []).map((userId) => teamNames.get(userId)).filter(Boolean);
              // The address the Relations tab opens a line at; the share window keeps its own button.
              const opened = (text: React.ReactNode) => (canOpenLines
                ? <RouterLink to={pathOf('budget', line)} className="kanap-cost-link">{text}</RouterLink>
                : text);
              return (
                <tr key={line.id}>
                  <td><RelationRef>{line.item_number != null ? opened(refOf('budget', line.item_number)) : DASH}</RelationRef></td>
                  <td>
                    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      {opened(line.product_name)}
                      {line.supplier_name && <Box component="span" className="kanap-cost-meta">{`· ${line.supplier_name}`}</Box>}
                      {line.source === 'budget_file' && <InfoHint text={t('portfolio:workspace.costs.lines.fromBudgetFile')} placement="right" />}
                      <NoAmountHint line={line} />
                    </Box>
                    {covers.length > 0 && (
                      <Box className="kanap-cost-meta" sx={{ ml: '0 !important' }}>
                        {t('portfolio:workspace.costs.lines.covers', { names: covers.join(', ') })}
                      </Box>
                    )}
                  </td>
                  <td className="r">
                    {entry?.line_amount != null
                      ? amount(entry.line_amount)
                      : entry?.fx_missing ? <FxMissingMark text={t('portfolio:workspace.costs.lines.fxMissing', { year })} /> : DASH}
                  </td>
                  <td className="r">{entry?.pct != null ? percentText(entry.pct, locale) : DASH}</td>
                  <td className="r">
                    {entry?.counted && (entry.counted.estimate !== entry.amount || entry.counted.at_completion !== entry.amount) && (
                      <>
                        <InfoHint
                          text={t('portfolio:workspace.costs.lines.counted', { estimate: amount(entry.counted.estimate), atCompletion: amount(entry.counted.at_completion) })}
                          placement="top"
                        />
                        {' '}
                      </>
                    )}
                    {entry ? amount(entry.amount) : DASH}
                  </td>
                  {canWrite && (
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>
                      {line.source === 'link' && (
                        <IconButton size="small" aria-label={t('portfolio:workspace.costs.lines.edit', { name: line.product_name })} onClick={() => setEditing(line)} sx={{ p: '2px', color: 'kanap.text.tertiary' }}>
                          <EditOutlinedIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      )}
                      {line.source === 'link' && canLink && (
                        <IconButton
                          size="small"
                          aria-label={t('portfolio:workspace.costs.lines.unlink', { name: line.product_name })}
                          onClick={() => unlink(line)}
                          sx={{ p: '2px', color: 'kanap.text.tertiary' }}
                        >
                          <CloseIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
            {hidden && (
              <tr>
                <td colSpan={2} className="kanap-text-tertiary">{t('portfolio:workspace.costs.rows.hiddenLines', { count: hidden.count })}</td>
                <td />
                <td />
                <td className="r">
                  {hidden.fx_missing && <FxMissingMark text={t('portfolio:workspace.costs.lines.fxMissingHidden')} />}
                  {' '}
                  {amount(hiddenYear?.amount ?? 0)}
                </td>
                {canWrite && <td />}
              </tr>
            )}
          </tbody>
        </table>
      )}
      {dialogs}
    </RelationsSection>
  );
}

type ShareDraft = { pct: string; amount: string; last: 'pct' | 'amount' | null };

/**
 * The share of a linked line, year by year: a percentage or an amount, the two shown together, one
 * worked out from the other; the value typed last is the one saved (D2). A year without a share shows
 * in its empty fields what it counts with: the last percentage of an earlier year, as the server
 * carries it over, else the whole line. On a project, the team members the line covers (D9, E3-10),
 * with their contract type. A request covers no one (P33).
 */
function LineShareDialog({ kind, base, line, data, columnLabel, typeName, onClose, onSaved }: {
  kind: 'projects' | 'requests';
  base: string;
  line: CostLine;
  data: RecordCosts;
  columnLabel: string;
  typeName: (typeId: string | null) => string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  const locale = useLocale();
  const shown = (value: number | null) => (value == null ? '' : formatDecimal(value, locale, 2));
  const [drafts, setDrafts] = React.useState<Record<number, ShareDraft>>(() => Object.fromEntries(
    line.years.map((entry) => [entry.year, ownShare(entry)
      ? { pct: shown(entry.pct), amount: shown(entry.amount), last: null }
      : { pct: '', amount: '', last: null }]),
  ));
  const team = kind === 'projects' ? data.team : undefined;
  const initialCovered = React.useMemo(() => [...(line.covered_user_ids ?? [])].sort(), [line]);
  const [covered, setCovered] = React.useState<string[]>(initialCovered);
  // The row each covered member's time is valued at, by user id ('' for the contributor profile's cost).
  const dayRates = line.day_rates ?? [];
  const initialRates = React.useMemo(() => Object.fromEntries(
    Object.entries(line.covered_rate_rows ?? {}).map(([userId, choice]) => [userId, choice.row_key]),
  ) as Record<string, string>, [line]);
  const [rates, setRates] = React.useState<Record<string, string>>(initialRates);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const type = (year: number, field: 'pct' | 'amount', text: string) => {
    const lineAmount = line.years.find((entry) => entry.year === year)?.line_amount ?? null;
    const value = parseAmount(text, locale);
    const other = value == null || !lineAmount
      ? ''
      : shown(field === 'pct' ? round2((lineAmount * value) / 100) : round2((value / lineAmount) * 100));
    setDrafts((current) => ({ ...current, [year]: field === 'pct' ? { pct: text, amount: other, last: 'pct' } : { pct: other, amount: text, last: 'amount' } }));
  };

  /**
   * What a year left empty counts with, as the fields stand: the percentage and the year it comes
   * from. An amount typed over a percentage changes its year only: the later years keep the percentage.
   */
  const carriedOver = (year: number): { pct: number; from?: number } => {
    for (const entry of [...line.years].reverse()) {
      if (entry.year >= year) continue;
      const draft = drafts[entry.year];
      const own = ownShare(entry);
      const pct = draft.last === 'pct'
        ? parseAmount(draft.pct, locale)
        : (draft.last === null || draft.amount.trim()) && own && 'pct' in own ? own.pct : null;
      if (pct != null) return { pct, from: entry.year };
    }
    return { pct: 100 };
  };

  const save = async () => {
    setError(null);
    const shares: Array<{ year: number; pct?: number; amount?: number }> = [];
    for (const [key, draft] of Object.entries(drafts)) {
      if (!draft.last) continue;
      const text = draft[draft.last].trim();
      const value = text ? parseAmount(text, locale) : null;
      if (text && value == null) {
        setError(t('errors:COST_SHARE_INVALID'));
        return;
      }
      shares.push(value == null ? { year: Number(key) } : { year: Number(key), [draft.last]: value });
    }
    const rateRows = Object.fromEntries(covered.map((userId) => [userId, rates[userId] ? { row_key: rates[userId] } : null]));
    const ratesChanged = covered.some((userId) => (rates[userId] ?? CARD_RATE) !== (initialRates[userId] ?? CARD_RATE));
    const coveredChanged = !!team && ([...covered].sort().join() !== initialCovered.join() || ratesChanged);
    setSaving(true);
    try {
      // The emptied years first: a year emptied here keeps the percentage that an amount of this save replaces.
      const emptied = (body: (typeof shares)[number]) => body.pct === undefined && body.amount === undefined;
      const ordered = [...shares.filter(emptied), ...shares.filter((body) => !emptied(body))];
      for (const body of ordered) await api.put(`${base}/${line.id}/shares`, body, { params: { tz: viewerTimeZone() } });
      if (coveredChanged) await api.put(`${base}/${line.id}/covered`, { user_ids: covered, rate_rows: rateRows });
      await onSaved();
    } catch (failure) {
      setError(getApiErrorMessage(failure, t, t('portfolio:workspace.costs.lineDialog.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  // The placeholder is the figure the year counts with: readable, in grey.
  const fieldSx = { width: 110, '& input': { textAlign: 'right' }, '& input::placeholder': { color: 'kanap.text.secondary', opacity: 1 } } as const;
  /**
   * A row in the rate list: its label takes the room left and ends with an ellipsis, its price stays
   * whole on the right. Both stay in the text (the ellipsis is drawn only), in the language's order.
   */
  const rowText = (row: CostDayRate) => {
    const label = row.label.trim() || t('portfolio:workspace.costs.lineDialog.rateRow', { position: row.position });
    // Without an exchange rate the row has no price to show: its label alone.
    if (row.daily_rate == null) return <Box component="span" sx={clippedSx}>{label}</Box>;
    const rate = t('portfolio:workspace.costs.rate.perDay', { amount: formatDecimal(row.daily_rate, locale, 2), currency: data.currency });
    const [before = '', after = ''] = t('portfolio:workspace.costs.lineDialog.rateOption', { label: LABEL_MARK, rate }).split(LABEL_MARK);
    return (
      <Box component="span" sx={rateRowSx}>
        {before && <Box component="span" sx={wholeSx}>{before}</Box>}
        <Box component="span" sx={clippedSx}>{label}</Box>
        {after && <Box component="span" sx={wholeSx}>{after}</Box>}
      </Box>
    );
  };
  /**
   * The rate list of a covered member: the cost of their contributor profile, then the rows priced per
   * day of the line. A stored choice whose row is not among them reads with its label kept.
   */
  const rateOptions = (userId: string) => {
    const stored = line.covered_rate_rows?.[userId];
    const offered = dayRates.some((row) => row.row_key === stored?.row_key);
    const found = stored && !offered ? offeredRow(dayRates, stored) : null;
    return [
      <MenuItem key={CARD_RATE} value={CARD_RATE}>{t('portfolio:workspace.costs.lineDialog.cardRate')}</MenuItem>,
      ...dayRates.map((row) => <MenuItem key={row.row_key} value={row.row_key}>{rowText(row)}</MenuItem>),
      ...(stored && !offered ? [
        <MenuItem key={stored.row_key} value={stored.row_key}>
          {found ? rowText(found) : (
            <Box component="span" sx={clippedSx}>
              {t('portfolio:workspace.costs.lineDialog.rateMissing', { label: stored.label || t('portfolio:workspace.costs.lineDialog.rateRowUnnamed') })}
            </Box>
          )}
        </MenuItem>,
      ] : []),
    ];
  };
  return (
    <KanapDialog
      open
      title={[refOf('budget', line.item_number), line.product_name].filter(Boolean).join(' · ')}
      onClose={onClose}
      onSave={save}
      saveLoading={saving}
    >
      <Box sx={effortTabSx}>
        <table className="kanap-table">
          <thead>
            <tr>
              <th>{t('portfolio:workspace.costs.lineDialog.year')}</th>
              <th className="r">{columnLabel}</th>
              <th className="r">{t('portfolio:workspace.costs.lineDialog.pct')}</th>
              <th className="r">{t('portfolio:workspace.costs.lineDialog.amount', { currency: data.currency })}</th>
            </tr>
          </thead>
          <tbody>
            {line.years.map((entry) => {
              const draft = drafts[entry.year];
              const empty = !draft.pct.trim() && !draft.amount.trim();
              const carried = carriedOver(entry.year);
              return (
                <tr key={entry.year}>
                  <td>
                    {entry.year}
                    {empty && carried.from !== undefined && (
                      <>{' '}<InfoHint text={t('portfolio:workspace.costs.lineDialog.carriedOver', { year: carried.from })} placement="right" /></>
                    )}
                  </td>
                  <td className="r">{entry.line_amount != null ? formatAmount(entry.line_amount, locale) : DASH}</td>
                  <td className="r">
                    <TextField
                      variant="standard"
                      size="small"
                      value={draft.pct}
                      placeholder={empty ? shown(carried.pct) : undefined}
                      onChange={(event) => type(entry.year, 'pct', event.target.value)}
                      inputProps={{ 'aria-label': t('portfolio:workspace.costs.lineDialog.pctOf', { year: entry.year }), inputMode: 'decimal' }}
                      sx={fieldSx}
                    />
                  </td>
                  <td className="r">
                    <TextField
                      variant="standard"
                      size="small"
                      value={draft.amount}
                      placeholder={empty ? shown(Math.round(((entry.line_amount ?? 0) * carried.pct) / 100)) : undefined}
                      onChange={(event) => type(entry.year, 'amount', event.target.value)}
                      inputProps={{ 'aria-label': t('portfolio:workspace.costs.lineDialog.amountOf', { year: entry.year, currency: data.currency }), inputMode: 'decimal' }}
                      sx={fieldSx}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {team && team.length > 0 && (
          <Box sx={{ mt: 2 }}>
            <Typography sx={{ fontSize: 12, color: 'kanap.text.tertiary', mb: 0.5 }}>{t('portfolio:workspace.costs.lineDialog.covered')}</Typography>
            {team.map((member) => (
              <Box key={member.user_id} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <FormControlLabel
                  sx={{ display: 'flex', ml: 0, flex: 1, minWidth: 0, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
                  control={(
                    <Checkbox
                      size="small"
                      checked={covered.includes(member.user_id)}
                      onChange={(event) => {
                        const ticked = event.target.checked;
                        setCovered((current) => (ticked ? [...current, member.user_id] : current.filter((userId) => userId !== member.user_id)));
                        // Unticked, the member loses their row: ticked again, they start from the profile's cost.
                        if (!ticked) setRates((current) => ({ ...current, [member.user_id]: CARD_RATE }));
                      }}
                    />
                  )}
                  label={(
                    <>
                      {personName(member)}
                      <Box component="span" className="kanap-cost-meta" sx={{ ml: '6px', fontSize: 12, color: 'kanap.text.tertiary' }}>
                        {typeName(member.employment_type_id)}
                      </Box>
                    </>
                  )}
                />
                {/* The rate: shown for a ticked member of a line that has rows priced per day (or a choice kept). */}
                {covered.includes(member.user_id) && (dayRates.length > 0 || line.covered_rate_rows?.[member.user_id]) && (
                  <Select
                    variant="standard"
                    size="small"
                    value={rates[member.user_id] ?? CARD_RATE}
                    displayEmpty
                    onChange={(event) => setRates((current) => ({ ...current, [member.user_id]: String(event.target.value) }))}
                    SelectDisplayProps={{ 'aria-label': t('portfolio:workspace.costs.lineDialog.rateOf', { name: personName(member) }) } as React.HTMLAttributes<HTMLDivElement>}
                    // The value and the choices keep the price whole: the label gives way.
                    sx={{ width: 240, fontSize: 13, '& .MuiSelect-select': { display: 'flex', alignItems: 'center', minWidth: 0 } }}
                    MenuProps={{ slotProps: { paper: { style: { maxWidth: 360 } } } }}
                  >
                    {rateOptions(member.user_id)}
                  </Select>
                )}
              </Box>
            ))}
          </Box>
        )}
        {error && <Typography role="alert" sx={{ fontSize: 12, color: 'kanap.danger', mt: 1.5 }}>{error}</Typography>}
      </Box>
    </KanapDialog>
  );
}
