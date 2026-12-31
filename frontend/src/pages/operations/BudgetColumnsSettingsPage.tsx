import React from 'react';
import { Box, MenuItem, Radio, Select, Switch, TextField, Tooltip, Typography } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useAuth } from '../../auth/AuthContext';
import { AMOUNT_COLUMNS } from '../../components/finance/amountColumns';
import type { AmountMeasure } from '../../components/finance/roundPeriod';
import { SettingsPage } from '../../components/settings/SettingsPage';
import { SettingField } from '../../components/settings/SettingField';
import { SettingsHistoryButton } from '../../components/history/SettingsHistoryButton';
import { useSettingsAutosave, type SettingsAutosave } from '../../components/settings/useSettingsAutosave';
import { useRequestedValues, type RequestedValues } from '../../components/settings/useRequestedValues';
import { BUDGET_COLUMNS_QUERY_KEY, useBudgetColumns, type BudgetColumnView } from '../../hooks/useBudgetColumns';
import { autosaveErrorMessage, isTransientSaveFailure } from '../../hooks/useAutosave';
import { useFieldDraft } from '../../hooks/useFieldDraft';
import {
  BudgetColumnsPatch,
  BudgetColumnsSettings,
  updateBudgetColumns,
} from '../../services/budgetColumns';
import { loadNamespace } from '../../i18n';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';

/** The server's limit on a column name, in characters (code points). */
const MAX_NAME_LENGTH = 40;
const P = 'operations.budgetColumnsSettings';
/** Control and invisible format characters (zero width, bidi marks, BOM), refused like the server does. */
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/u;
/** Names compare like the server compares them: composed form, case folded. */
const fold = (name: string) => name.normalize('NFC').toLowerCase();

/** English product name of a column, by its label key, or '' while the English texts are not loaded. */
export type EnglishColumnName = (labelKey: string) => string;

/** Draft of the page: names as typed, flags and default as chosen. */
export type BudgetColumnsDraft = {
  labels: Record<AmountMeasure, string>;
  enabled: Record<AmountMeasure, boolean>;
  group_spread: Record<AmountMeasure, boolean>;
  default_column: AmountMeasure;
  /** The column the projects read; null: the default column, which they follow. */
  project_column: AmountMeasure | null;
};

/** The name as the server stores it: trimmed, inner spaces collapsed, blank = the standard name. */
export function normalizeColumnName(value: string): string | null {
  const name = value.trim().replace(/\s+/g, ' ');
  return name === '' ? null : name;
}

export function draftFromSettings(settings: BudgetColumnsSettings): BudgetColumnsDraft {
  const labels = {} as Record<AmountMeasure, string>;
  for (const { measure } of AMOUNT_COLUMNS) labels[measure] = settings.labels[measure] ?? '';
  return {
    labels,
    enabled: { ...settings.enabled },
    group_spread: { ...settings.group_spread },
    default_column: settings.default_column,
    project_column: settings.project_column ?? null,
  };
}

export type DraftErrors = {
  /** Per column: a name problem, in plain words. */
  names: Partial<Record<AmountMeasure, string>>;
  /** A problem with the whole set (nothing shown, hidden default, hidden column of the projects). */
  form: string | null;
};

/**
 * The server's rules, checked first with translated messages. A column without a name of its own
 * goes by its standard name: the translated one the user sees and the English one the server checks.
 */
export function validateBudgetColumnsDraft(
  draft: BudgetColumnsDraft,
  t: TFunction,
  englishName: EnglishColumnName = () => '',
): DraftErrors {
  const names: DraftErrors['names'] = {};
  const earlier: Array<{ measure: AmountMeasure; custom: boolean; names: string[] }> = [];
  for (const { measure, labelKey } of AMOUNT_COLUMNS) {
    const custom = normalizeColumnName(draft.labels[measure]);
    if (custom && CONTROL_OR_FORMAT.test(custom)) {
      names[measure] = t(`${P}.errors.controlCharacters`);
      continue;
    }
    if (custom && Array.from(custom).length > MAX_NAME_LENGTH) {
      names[measure] = t(`${P}.errors.tooLong`, { max: MAX_NAME_LENGTH });
      continue;
    }
    const own = custom ? [custom] : [t(labelKey), englishName(labelKey)].filter(Boolean);
    for (const other of earlier) {
      const clash = own.find((name) => other.names.some((n) => fold(n) === fold(name)));
      if (clash) {
        // The error goes on a name the user typed, the later one when both are typed.
        names[custom || !other.custom ? measure : other.measure] = t(`${P}.errors.duplicate`, { name: clash });
        break;
      }
    }
    earlier.push({ measure, custom: !!custom, names: own });
  }
  let form: string | null = null;
  if (!AMOUNT_COLUMNS.some(({ measure }) => draft.enabled[measure])) form = t(`${P}.errors.allHidden`);
  else if (!draft.enabled[draft.default_column]) form = t(`${P}.errors.defaultHidden`);
  else if (draft.project_column && !draft.enabled[draft.project_column]) form = t(`${P}.errors.projectHidden`);
  return { names, form };
}

const headSx = { textAlign: 'left', fontSize: 12, fontWeight: 500, color: 'kanap.text.tertiary', px: 1, py: 0.75, whiteSpace: 'nowrap' } as const;
const cellSx = { px: 1, py: 0.75, fontSize: 13, color: 'kanap.text.primary', verticalAlign: 'top' } as const;
const controlCellSx = { ...cellSx, py: 0.25 } as const;
/** Centres a switch (24px) on the name field of its row, as the radio is. */
const cellSwitchSx = { mt: '6px' } as const;
const headInfoSx = { fontSize: 13, color: 'kanap.text.tertiary', verticalAlign: 'middle', ml: 0.5 } as const;

/** A header with its explanation one hover away, the same info icon as the spread panel of the budget tab. */
function HeadWithInfo({ label, info }: { label: string; info: string }) {
  return (
    <Box component="th" sx={headSx}>
      {label}
      <Tooltip title={info}>
        {/* aria-hidden off: SvgIcon hides itself from assistive technology by default. */}
        <InfoOutlinedIcon tabIndex={0} role="img" aria-hidden={false} aria-label={info} sx={headInfoSx} />
      </Tooltip>
    </Box>
  );
}


/** A choice of the page: a flag of a column, the default column, or the column of the projects. */
type ChoiceField = `enabled.${AmountMeasure}` | `group_spread.${AmountMeasure}` | 'default_column' | 'project_column';
type ChoiceValue = boolean | AmountMeasure | null;
/** Choices shown before the server has them: being sent, or refused by the checks and kept with their error. */
type Overlay = Partial<Record<ChoiceField, ChoiceValue>>;

function withOverlay(draft: BudgetColumnsDraft, overlay: Overlay): BudgetColumnsDraft {
  const next: BudgetColumnsDraft = { ...draft, enabled: { ...draft.enabled }, group_spread: { ...draft.group_spread } };
  for (const [field, value] of Object.entries(overlay) as Array<[ChoiceField, ChoiceValue]>) {
    if (field === 'default_column') next.default_column = value as AmountMeasure;
    else if (field === 'project_column') next.project_column = value as AmountMeasure | null;
    else {
      const [map, measure] = field.split('.') as ['enabled' | 'group_spread', AmountMeasure];
      next[map][measure] = value as boolean;
    }
  }
  return next;
}

function without(overlay: Overlay, field: ChoiceField): Overlay {
  const next = { ...overlay };
  delete next[field];
  return next;
}

const errorLineSx = { fontSize: 12, color: 'kanap.danger', mt: 0.25 } as const;

/**
 * The widths of the table's columns, fixed so that a refusal appearing under a field wraps in its
 * cell instead of moving the columns beside it. Follows takes what the others leave.
 */
const COLUMN_WIDTHS = [72, 264, 176, undefined, 112] as const;

type ColumnRowProps = {
  column: BudgetColumnView;
  draft: BudgetColumnsDraft;
  readOnly: boolean;
  autosave: SettingsAutosave;
  /** The names asked of the server: a name typed is compared with the one it holds or was last asked for. */
  requested: RequestedValues;
  /** The refusal of a name typed for the column, or null when the server would take it. */
  nameErrorOf: (measure: AmountMeasure, typed: string) => string | null;
  /** The refusal of a choice of this row (the page's checks or the server's), under it. */
  choiceError: (field: ChoiceField) => string | null;
  /** The server's refusal of a field, in plain words, until that field changes again. */
  serverErrorOf: (field: string) => string | null;
  choose: (field: ChoiceField, value: ChoiceValue) => void;
  send: (patch: BudgetColumnsPatch) => Promise<void>;
  /** The id of the refusal of the default column: the radios of every row point to it. */
  defaultErrorId: string;
};

/** One column of the table: its name, saved as it is typed, and its three choices, saved when chosen. */
/** A name as the server stores it, '' for the standard name: the form compared when the field is left. */
const storedFormOfName = (text: string) => normalizeColumnName(text) ?? '';

function ColumnRow({ column, draft, readOnly, autosave, requested, nameErrorOf, choiceError, serverErrorOf, choose, send, defaultErrorId }: ColumnRowProps) {
  const { t } = useTranslation(['ops', 'common']);
  const { measure } = column;
  const savedLabel = column.customLabel ?? '';
  const name = useFieldDraft(savedLabel, storedFormOfName);
  const productName = t(column.labelKey);
  const nameError = (normalizeColumnName(name.draft) === (column.customLabel ?? null) ? null : nameErrorOf(measure, name.draft))
    ?? serverErrorOf(`labels.${measure}`);
  const nameErrorId = React.useId();
  const shownName = column.label;
  const rowId = React.useId();
  const errorIdOf = (field: ChoiceField) => (field === 'default_column' ? defaultErrorId : `${rowId}-${field}`);
  const errorOf = (field: ChoiceField) => {
    const error = choiceError(field);
    return error ? <Typography id={errorIdOf(field)} role="alert" sx={errorLineSx}>{error}</Typography> : null;
  };
  // A choice's refusal is tied to its control, marked invalid while the refusal shows.
  const ariaOf = (field: ChoiceField) => (choiceError(field)
    ? { 'aria-describedby': errorIdOf(field), 'aria-invalid': true as const }
    : {});

  const onName = (value: string) => {
    name.setDraft(value);
    const label = normalizeColumnName(value);
    const field = `labels.${measure}`;
    // A refused name, or the one the server holds or was last asked for: nothing to send.
    const refused = label !== (column.customLabel ?? null) && nameErrorOf(measure, value);
    autosave.type(field, refused || label === requested.held(field, column.customLabel ?? null)
      ? null
      : async () => {
        try {
          await requested.send(field, label, () => send({ labels: { [measure]: label } }));
        } catch (failure) {
          // Refused by the server: the stored name shows again, unless something else was typed
          // since. A save the busy server put off keeps the name typed: it is sent again.
          if (!isTransientSaveFailure(failure)) name.revert(value);
          throw failure;
        }
      });
  };

  return (
    <Box component="tr" data-testid={`budget-column-row-${column.position}`}>
      <Box component="td" sx={{ ...cellSx, fontVariantNumeric: 'tabular-nums', color: 'kanap.text.secondary' }}>
        {column.position}
      </Box>
      <Box component="td" sx={controlCellSx}>
        <TextField
          variant="standard"
          size="small"
          value={name.draft}
          placeholder={productName}
          onChange={(e) => onName(e.target.value)}
          onFocus={name.onFocus}
          onBlur={() => {
            name.onBlur();
            autosave.commit();
          }}
          error={!!nameError}
          InputProps={{ readOnly }}
          inputProps={{
            'aria-label': t(`${P}.nameOf`, { position: column.position }),
            'aria-describedby': nameError ? nameErrorId : undefined,
          }}
          sx={{ width: 240 }}
        />
        {nameError && (
          <Typography id={nameErrorId} sx={errorLineSx}>{nameError}</Typography>
        )}
        {/* The column's header in the budget file, which a new name does not change. */}
        <Typography sx={{ fontSize: 11, color: 'kanap.text.tertiary', mt: 0.25 }}>
          {t(`${P}.inFiles`, { name: `${column.freezeKey}_${new Date().getFullYear()}` })}
        </Typography>
      </Box>
      <Box component="td" sx={controlCellSx}>
        <Switch
          size="small"
          sx={cellSwitchSx}
          checked={draft.enabled[measure]}
          onChange={(e) => choose(`enabled.${measure}`, e.target.checked)}
          disabled={readOnly}
          inputProps={{ 'aria-label': t(`${P}.shownOf`, { column: shownName }), ...ariaOf(`enabled.${measure}`) }}
        />
        {errorOf(`enabled.${measure}`)}
      </Box>
      <Box component="td" sx={controlCellSx}>
        <Switch
          size="small"
          sx={cellSwitchSx}
          checked={draft.group_spread[measure]}
          onChange={(e) => choose(`group_spread.${measure}`, e.target.checked)}
          disabled={readOnly}
          inputProps={{ 'aria-label': t(`${P}.followsOf`, { column: shownName }), ...ariaOf(`group_spread.${measure}`) }}
        />
        {errorOf(`group_spread.${measure}`)}
      </Box>
      <Box component="td" sx={controlCellSx}>
        <Radio
          size="small"
          name="budget-default-column"
          value={measure}
          checked={draft.default_column === measure}
          onChange={() => choose('default_column', measure)}
          disabled={readOnly}
          // The radios spread over the rows have no group element: each one carries the set's refusal.
          inputProps={{ 'aria-label': t(`${P}.defaultOf`, { column: shownName }), ...ariaOf('default_column') }}
        />
        {draft.default_column === measure && errorOf('default_column')}
      </Box>
    </Box>
  );
}

/**
 * Budget columns: each change is saved on its own, a name as it is typed, a choice when it is
 * made. A change the page's checks refuse is never sent: it stays on screen with its reason (a
 * switch refused shows its stored value again, its reason under it), and the stored setting stays,
 * until another change. A change the server refuses shows the stored value
 * again at once, its refusal under the field until that field changes again. While a busy server
 * makes a save wait, the value chosen stays on screen.
 */
export default function BudgetColumnsSettingsPage() {
  const { t, i18n } = useTranslation(['ops', 'common']);
  // The server checks names against the English product names, whatever the viewer's language:
  // the English texts of the page are loaded on demand like any other namespace.
  const [englishReady, setEnglishReady] = React.useState(() => i18n.hasResourceBundle('en', 'ops'));
  React.useEffect(() => {
    if (englishReady) return undefined;
    let live = true;
    loadNamespace('en', 'ops').then(
      () => { if (live) setEnglishReady(true); },
      () => undefined,
    );
    return () => { live = false; };
  }, [englishReady]);
  const englishName = React.useCallback<EnglishColumnName>((labelKey) => {
    if (!englishReady) return '';
    const key = labelKey.replace(/^ops:/, '');
    return i18n.exists(key, { lng: 'en', ns: 'ops' }) ? i18n.getFixedT('en', 'ops')(key) : '';
  }, [englishReady, i18n]);
  const { hasLevel } = useAuth();
  const canEdit = hasLevel('budget_ops', 'admin');
  const queryClient = useQueryClient();
  const budgetColumns = useBudgetColumns();
  const saved = budgetColumns.settings;
  const autosave = useSettingsAutosave();
  const requested = useRequestedValues();

  const [overlay, setOverlay] = React.useState<Overlay>({});
  const [refused, setRefused] = React.useState<{ field: ChoiceField; error: string } | null>(null);
  const draft = React.useMemo(() => withOverlay(draftFromSettings(saved), overlay), [saved, overlay]);
  // What the server holds once the choices being sent land, without a refused one.
  const accepted = React.useMemo(
    () => withOverlay(draftFromSettings(saved), refused ? without(overlay, refused.field) : overlay),
    [saved, overlay, refused],
  );

  const send = React.useCallback(async (patch: BudgetColumnsPatch) => {
    const next = await updateBudgetColumns(patch);
    queryClient.setQueryData(BUDGET_COLUMNS_QUERY_KEY, next);
    void queryClient.invalidateQueries({ queryKey: BUDGET_COLUMNS_QUERY_KEY });
  }, [queryClient]);

  const nameErrorOf = React.useCallback((measure: AmountMeasure, typed: string): string | null => {
    const before = validateBudgetColumnsDraft(accepted, t, englishName).names;
    const after = validateBudgetColumnsDraft({ ...accepted, labels: { ...accepted.labels, [measure]: typed } }, t, englishName).names;
    // A clash with a stored name is the typed name's fault, whichever row comes first.
    return after[measure] ?? Object.entries(after).find(([other]) => other !== measure && !before[other as AmountMeasure])?.[1] ?? null;
  }, [accepted, t, englishName]);

  const choose = (field: ChoiceField, value: ChoiceValue) => {
    // A choice refused before goes back to the stored value once another one changes.
    const base = refused && refused.field !== field ? without(overlay, refused.field) : overlay;
    const next: Overlay = { ...base, [field]: value };
    const form = validateBudgetColumnsDraft(withOverlay(draftFromSettings(saved), next), t, englishName).form;
    if (form) {
      // A switch the checks refuse to turn off shows its stored value again, the refusal under it.
      setOverlay(field.startsWith('enabled.') ? without(next, field) : next);
      setRefused({ field, error: form });
      autosave.choose(field, null);
      return;
    }
    const wasRefused = refused?.field === field;
    setRefused(null);
    if (wasRefused && readChoice(draftFromSettings(saved), field) === value) {
      // Back to the stored value before anything was sent.
      setOverlay(without(next, field));
      autosave.choose(field, null);
      return;
    }
    setOverlay(next);
    const patch: BudgetColumnsPatch = field === 'default_column'
      ? { default_column: value as AmountMeasure }
      : field === 'project_column'
        ? { project_column: value as AmountMeasure | null }
        : { [field.split('.')[0]]: { [field.split('.')[1]]: value } };
    const settle = () => setOverlay((current) => (current[field] === value ? without(current, field) : current));
    autosave.choose(field, async () => {
      try {
        await send(patch);
      } catch (failure) {
        // Refused by the server: the stored value is back. Put off by a busy server: the value
        // chosen stays on screen while the save is kept and sent again.
        if (!isTransientSaveFailure(failure)) settle();
        throw failure;
      }
      // Landed: the stored setting shows it.
      settle();
    });
  };

  // Not loaded: the standard values on screen would not be the tenant's, so nothing is offered.
  const loadFailed = !!budgetColumns.error;
  const readOnly = !canEdit;
  // A save the busy server put off, kept once its retries are spent: it goes with the next change.
  const serverError = canEdit && autosave.error ? autosaveErrorMessage(autosave.error, t, t(`${P}.errors.saveFailed`)) : null;
  const { errorOf: refusalOf } = autosave;
  const defaultErrorId = React.useId();
  const serverErrorOf = React.useCallback((field: string) => {
    const refusal = refusalOf(field);
    return refusal ? getApiErrorMessage(refusal, t, t(`${P}.errors.saveFailed`)) : null;
  }, [refusalOf, t]);

  return (
    <SettingsPage
      title={t(`${P}.title`)}
      status={autosave.status}
      history={<SettingsHistoryButton pageId="budget.columns" />}
      readOnly={readOnly}
      loading={!budgetColumns.ready}
      error={loadFailed ? t(`${P}.loadError`) : undefined}
    >
      <Box sx={{ overflowX: 'auto', mt: 2 }}>
        <Box component="table" sx={{ width: '100%', minWidth: 840, tableLayout: 'fixed', borderCollapse: 'collapse', '& th': { borderBottom: '1px solid', borderColor: 'kanap.border.default' }, '& tbody td': { borderBottom: '1px solid', borderColor: 'kanap.border.soft' } }}>
          <colgroup>
            {COLUMN_WIDTHS.map((width, index) => <col key={index} style={width ? { width } : undefined} />)}
          </colgroup>
          <Box component="thead">
            <Box component="tr">
              <Box component="th" sx={headSx}>{t(`${P}.column`)}</Box>
              <Box component="th" sx={headSx}>{t(`${P}.name`)}</Box>
              <HeadWithInfo label={t(`${P}.shown`)} info={t(`${P}.helpHidden`)} />
              <HeadWithInfo label={t(`${P}.follows`)} info={t(`${P}.helpFollows`)} />
              <HeadWithInfo label={t(`${P}.default`)} info={t(`${P}.helpDefault`)} />
            </Box>
          </Box>
          <Box component="tbody">
            {budgetColumns.all.map((column) => (
              <ColumnRow
                key={column.measure}
                column={column}
                draft={draft}
                readOnly={readOnly}
                autosave={autosave}
                requested={requested}
                nameErrorOf={nameErrorOf}
                choiceError={(field) => (refused?.field === field ? refused.error : serverErrorOf(field))}
                serverErrorOf={serverErrorOf}
                choose={choose}
                send={send}
                defaultErrorId={defaultErrorId}
              />
            ))}
          </Box>
        </Box>
      </Box>
      <Box sx={{ mt: 3 }}>
        <SettingField
          label={t(`${P}.projectColumn`)}
          hint={t(`${P}.helpProjectColumn`)}
          error={refused?.field === 'project_column' ? refused.error : serverErrorOf('project_column')}
        >
          {({ readOnly: fieldReadOnly, aria }) => (
            <Select
              variant="standard"
              displayEmpty
              value={draft.project_column ?? ''}
              onChange={(event) => choose('project_column', (event.target.value || null) as AmountMeasure | null)}
              readOnly={fieldReadOnly}
              SelectDisplayProps={{ 'aria-label': t(`${P}.projectColumn`), ...aria } as React.HTMLAttributes<HTMLDivElement>}
              sx={{ width: 320 }}
            >
              <MenuItem value="">{t(`${P}.projectColumnDefault`, { column: budgetColumns.get(draft.default_column).label })}</MenuItem>
              {/* The shown columns: the projects cannot read a hidden one. */}
              {budgetColumns.all.filter((column) => draft.enabled[column.measure] || column.measure === draft.project_column).map((column) => (
                <MenuItem key={column.measure} value={column.measure}>{column.label}</MenuItem>
              ))}
            </Select>
          )}
        </SettingField>
      </Box>
      {serverError && (
        <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger', mt: 1.5 }}>{serverError}</Typography>
      )}
    </SettingsPage>
  );
}

function readChoice(draft: BudgetColumnsDraft, field: ChoiceField): ChoiceValue {
  if (field === 'default_column') return draft.default_column;
  if (field === 'project_column') return draft.project_column;
  const [map, measure] = field.split('.') as ['enabled' | 'group_spread', AmountMeasure];
  return draft[map][measure];
}
