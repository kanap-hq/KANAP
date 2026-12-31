import React from 'react';
import { Alert, Autocomplete, Box, CircularProgress, MenuItem, Select, Stack, TextField, Tooltip, Typography } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { screenLanguage } from '../../../components/csv/readings';
import { KanapDialog, PropertyRow } from '../../../components/design';
import { useFeatures } from '../../../config/FeaturesContext';
import { MONO_FONT_FAMILY } from '../../../config/ThemeContext';
import { OPTION_HINT_DELAY_MS } from '../../../components/fields/OptionWithHint';
import useItOpsEnumOptions from '../../../hooks/useItOpsEnumOptions';
import type { ItOpsEnumOption } from '../../../services/itOpsSettings';
import { drawerAutocompleteListboxSx, drawerMenuItemSx } from '../../../theme/formSx';
import { getApiErrorMessage, isDuplicateError } from '../../../utils/apiErrorMessage';
import { isHeldUnknown, offeredCatalogOptions } from '../../../utils/catalogOffered';
import type { SoftwareKind } from '../../../utils/softwareKind';

type CatalogEntry = {
  key: string;
  /** What adopting it creates: a browser or a common tool is a utility. */
  kind?: SoftwareKind;
  name: string;
  editor: string | null;
  family: string | null;
  /** The hosting type the adoption writes, a code of the tenant's hosting types. */
  hosting_type: string | null;
  versions: number;
  latest_version: string | null;
  /** What the product is and what it is for, in the screen language. */
  description?: string | null;
  /** Reference (`TEC-n`) of the technology typed by hand under this name, or null. */
  completes: string | null;
};

/** A catalog entry the tenant already adopted. The reference is that technology. */
type AdoptedCatalogEntry = {
  key: string;
  name: string;
  editor: string | null;
  family: string | null;
  family_label: string;
  /** A technology or a utility: the reference says it too. */
  kind: SoftwareKind;
  reference: string;
  id: string;
};

/** A name published on CVE.org that no catalog entry carries, with the technology it leads to when there is one. */
type CveNameOffer = {
  vendor: string;
  product: string;
  /** What the technology is called: the product, after its publisher when the product alone does not say which one. */
  name: string;
  /** The publisher to write: null when the records name none. */
  editor: string | null;
  cve_count: number;
  technology: { id: string; reference: string; name: string } | null;
};

type Props = {
  open: boolean;
  onClose: () => void;
  /** Called with the reference of what was adopted or created: a technology (`TEC-n`), or a utility (`UTI-n`). */
  onCreated: (reference: string, kind: SoftwareKind) => void;
};

const SEARCH_DEBOUNCE_MS = 250;
/** The shortest search the CVE.org names answer. */
const CVE_SEARCH_MIN = 2;

/** One line of a picker option: the shared ellipsis, so a long name or family never wraps or spills. */
const optionLineSx = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;

/**
 * Two text lines, the same height on every product: the name, the family on the right of that line,
 * the editor under it. The classes take their type from `drawerAutocompleteListboxSx`.
 */
const catalogRowSx = (busy: boolean) => (theme: Theme) => ({
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  alignItems: 'stretch',
  width: '100%',
  minWidth: 0,
  maxWidth: '100%',
  boxSizing: 'border-box' as const,
  overflow: 'hidden',
  border: 0,
  borderBottom: `1px solid ${theme.palette.kanap.border.soft}`,
  bgcolor: 'transparent',
  color: theme.palette.kanap.text.primary,
  font: 'inherit',
  textAlign: 'left' as const,
  px: 0.5,
  py: '6px',
  cursor: busy ? 'default' : 'pointer',
  '&:hover': { bgcolor: theme.palette.kanap.bg.hover },
  '&:focus-visible': {
    outline: `2px solid ${theme.palette.kanap.teal}`,
    outlineOffset: -2,
    bgcolor: theme.palette.kanap.bg.hover,
  },
});

/** The heading of a group under the catalog entries. */
const groupHeadingSx = (first: boolean) => (theme: Theme) => ({
  px: 0.5,
  pt: first ? 0.75 : 1.25,
  pb: 0.25,
  fontSize: 11,
  fontWeight: 500,
  lineHeight: 1.5,
  color: theme.palette.kanap.text.tertiary,
});

/**
 * One catalog product. The hosting type is chosen at adoption and stays off this line.
 * The description is the delayed tooltip (and the accessible description), never a third line.
 * Without one, a name the line cuts has the same tooltip. A count beside the name stays whole.
 * A reference this entry would complete shares the editor's line.
 * An entry the tenant already adopted shows that technology's reference there instead, and opens it.
 */
function CatalogRow({ entry, familyLabel, count, busy, onAdopt, adoptedReference, onOpen }: {
  entry: CatalogEntry;
  familyLabel?: string;
  /** Shown in place of the family. */
  count?: string;
  busy: boolean;
  onAdopt?: (entry: CatalogEntry) => void;
  /** Set when the tenant already has this entry: shown in place of adopting it. */
  adoptedReference?: string;
  onOpen?: (reference: string) => void;
}) {
  const { t } = useTranslation('it');
  const hintId = React.useId();
  const nameRef = React.useRef<HTMLSpanElement>(null);
  const [nameCut, setNameCut] = React.useState(false);
  const readNameCut = () => setNameCut(!!nameRef.current && nameRef.current.scrollWidth > nameRef.current.clientWidth);
  const description = entry.description?.trim() || '';
  const completesLabel = !adoptedReference && entry.completes
    ? t('pages.technologies.create.completes', { reference: entry.completes })
    : '';
  const row = (
    <Box
      role="listitem"
      component="button"
      type="button"
      disabled={busy}
      onClick={() => {
        if (adoptedReference) onOpen?.(adoptedReference);
        else onAdopt?.(entry);
      }}
      onMouseEnter={readNameCut}
      onFocus={readNameCut}
      // Tooltip with `describeChild` sets a native title while closed: keep only the delayed tooltip.
      title={undefined}
      aria-describedby={description ? hintId : undefined}
      sx={catalogRowSx(busy)}
    >
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, width: '100%', minWidth: 0 }}>
        <Box component="span" ref={nameRef} className="kanap-autocomplete-option-primary" sx={{ ...optionLineSx, flex: '1 1 auto' }}>
          {entry.name}
        </Box>
        {count ? (
          <Box component="span" className="kanap-autocomplete-option-secondary" sx={{ '&&': { mt: 0 }, flex: '0 0 auto', whiteSpace: 'nowrap' }}>
            {count}
          </Box>
        ) : familyLabel ? (
          <Box component="span" className="kanap-autocomplete-option-secondary kanap-catalog-family">
            {familyLabel}
          </Box>
        ) : null}
      </Box>
      {/* Always present, so a product without an editor stays the same height as the others.
          The completion mention, or the reference of an entry already adopted, stays on this line. */}
      {adoptedReference ? (
        <Box
          component="span"
          className="kanap-autocomplete-option-secondary"
          sx={{ display: 'flex', alignItems: 'baseline', gap: 1, width: '100%', minWidth: 0 }}
        >
          <Box component="span" sx={{ ...optionLineSx, flex: '1 1 auto' }}>
            {entry.editor || '\u00a0'}
          </Box>
          <Box
            component="span"
            sx={{
              flex: '0 0 auto',
              whiteSpace: 'nowrap',
              fontFamily: MONO_FONT_FAMILY,
              fontVariantNumeric: 'tabular-nums',
              color: 'kanap.text.tertiary',
            }}
          >
            {adoptedReference}
          </Box>
        </Box>
      ) : completesLabel ? (
        <Box
          component="span"
          className="kanap-autocomplete-option-secondary"
          sx={{ display: 'flex', alignItems: 'baseline', gap: 1, width: '100%', minWidth: 0 }}
        >
          <Box component="span" sx={{ ...optionLineSx, flex: '1 1 auto' }}>
            {entry.editor || completesLabel}
          </Box>
          {entry.editor ? (
            <Box component="span" sx={{ flex: '0 0 auto', whiteSpace: 'nowrap' }}>
              {completesLabel}
            </Box>
          ) : null}
        </Box>
      ) : (
        <Box component="span" className="kanap-autocomplete-option-secondary" sx={{ ...optionLineSx, display: 'block' }}>
          {entry.editor || '\u00a0'}
        </Box>
      )}
      {description ? <span id={hintId} hidden>{description}</span> : null}
    </Box>
  );
  return (
    <Tooltip
      title={description || (nameCut ? entry.name : '')}
      placement="bottom-start"
      enterDelay={OPTION_HINT_DELAY_MS}
      enterNextDelay={OPTION_HINT_DELAY_MS}
      describeChild
      disableInteractive
    >
      {row}
    </Tooltip>
  );
}

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Editors offered while typing: the tenant's and the catalog's. */
export function EditorField({ value, onChange, disabled, placeholder, onBlur }: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  onBlur?: () => void;
}) {
  const debounced = useDebounced(value, SEARCH_DEBOUNCE_MS);
  const editorsQuery = useQuery({
    queryKey: ['technology-editors', debounced],
    queryFn: async () => (await api.get<{ items: string[] }>('/technologies/editors', { params: { q: debounced || undefined } })).data.items || [],
    enabled: !disabled,
    staleTime: 30_000,
  });
  return (
    <Autocomplete
      freeSolo
      options={editorsQuery.data || []}
      inputValue={value}
      onInputChange={(_, next) => onChange(next)}
      disabled={disabled}
      ListboxProps={{ sx: drawerAutocompleteListboxSx }}
      renderInput={(params) => <TextField {...params} variant="standard" placeholder={placeholder} onBlur={onBlur} />}
    />
  );
}

/**
 * Creation of a technology: the catalog first (entries the tenant has not adopted; one click adopts
 * it with its versions, or completes the technology already typed under that name). A search that
 * matches an entry already adopted lists it underneath, and a click opens that technology. Then the
 * products only CVE.org knows, when the instance receives its list: one click creates the technology
 * with the name its vulnerabilities are followed by, or opens the one that carries it. Then a free
 * entry.
 */
export default function TechnologyCreateDialog({ open, onClose, onCreated }: Props) {
  const { t, i18n } = useTranslation(['it', 'common']);
  const language = screenLanguage(i18n.resolvedLanguage || i18n.language);
  const queryClient = useQueryClient();
  const { byField, labelFor } = useItOpsEnumOptions();
  const [manual, setManual] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const searchRef = React.useRef<HTMLInputElement>(null);
  const [draft, setDraft] = React.useState({ name: '', family: '', editor: '', hosting_type: '' });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [nameTaken, setNameTaken] = React.useState(false);
  const debouncedSearch = useDebounced(search.trim(), SEARCH_DEBOUNCE_MS);
  const adoptedHeadingId = React.useId();
  const cveHeadingId = React.useId();
  const { config } = useFeatures();
  // Types in use; on premises by default, as the server does (`backend/src/technologies/hosting-type.ts`).
  // Rule P7: a new technology holds nothing, so only the types still offered.
  const hostingTypes = offeredCatalogOptions(byField.hostingType).filter((option) => !isHeldUnknown(option)) as ItOpsEnumOption[];
  const defaultHostingType = (hostingTypes.find((option) => option.code === 'on_prem')
    ?? hostingTypes.find((option) => option.category === 'on_prem')
    ?? hostingTypes[0])?.code ?? '';
  const hostingType = draft.hosting_type || defaultHostingType;

  React.useEffect(() => {
    if (!open) return;
    setManual(false);
    setSearch('');
    setDraft({ name: '', family: '', editor: '', hosting_type: '' });
    setError(null);
    setNameTaken(false);
  }, [open]);

  const catalogQuery = useQuery({
    queryKey: ['technology-catalog', debouncedSearch, language],
    queryFn: async () => {
      const data = (await api.get<{ items?: CatalogEntry[]; adopted?: AdoptedCatalogEntry[] }>('/technologies/catalog', {
        params: { q: debouncedSearch || undefined, language },
      })).data;
      return { items: data.items || [], adopted: data.adopted || [] };
    },
    enabled: open && !manual,
    placeholderData: (previous) => previous,
  });

  const cveSearch = config.features.cveNames && search.trim().length >= CVE_SEARCH_MIN;
  const cveQuery = useQuery({
    queryKey: ['technology-cve-name-offers', debouncedSearch],
    queryFn: async () => (await api.get<{ items?: CveNameOffer[] }>('/technologies/cve-names', { params: { q: debouncedSearch } })).data.items || [],
    enabled: open && !manual && cveSearch && debouncedSearch.length >= CVE_SEARCH_MIN,
    placeholderData: keepPreviousData,
  });

  const finish = async (reference: string, kind: SoftwareKind = 'technology') => {
    await queryClient.invalidateQueries({ predicate: (query) => String(query.queryKey[0]).startsWith('technolog') });
    onCreated(reference, kind);
  };

  const adopt = async (entry: CatalogEntry) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ technology: { reference: string; kind?: SoftwareKind } }>('/technologies/adopt', { catalog_key: entry.key, language });
      await finish(res.data.technology.reference, res.data.technology.kind);
    } catch (err) {
      setError(getApiErrorMessage(err, t, t('workspace.technology.messages.createFailed')));
    } finally {
      setBusy(false);
    }
  };

  const createFromCveName = async (offer: CveNameOffer) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ technology: { reference: string } }>('/technologies/from-product', {
        target: { kind: 'cve_name', vendor: offer.vendor, product: offer.product },
      });
      await finish(res.data.technology.reference);
    } catch (err) {
      setError(isDuplicateError(err)
        ? t('workspace.technology.messages.duplicateName')
        : getApiErrorMessage(err, t, t('workspace.technology.messages.createFailed')));
    } finally {
      setBusy(false);
    }
  };

  const createManual = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ reference: string }>('/technologies', {
        name: draft.name.trim(),
        family: draft.family || undefined,
        editor: draft.editor.trim() || undefined,
        hosting_type: hostingType || undefined,
      });
      await finish(res.data.reference);
    } catch (err) {
      // A name the tenant already has is said under the name field, in the user's language.
      if (isDuplicateError(err)) setNameTaken(true);
      else setError(getApiErrorMessage(err, t, t('workspace.technology.messages.createFailed')));
    } finally {
      setBusy(false);
    }
  };

  const linkSx = (theme: any) => ({
    alignSelf: 'flex-start',
    border: 0,
    p: 0,
    bgcolor: 'transparent',
    color: theme.palette.kanap.teal,
    font: 'inherit',
    fontSize: 13,
    cursor: 'pointer',
  });

  const entries = catalogQuery.data?.items || [];
  // Hidden while the box is empty, including before the debounced request returns that fact.
  const adopted = search.trim() ? (catalogQuery.data?.adopted || []) : [];
  const cveNames = cveSearch ? (cveQuery.data || []) : [];
  const cveFailed = cveSearch && cveQuery.isError;
  const showNoMatch = !catalogQuery.isFetching && entries.length === 0 && adopted.length === 0
    && !(cveSearch && cveQuery.isFetching) && cveNames.length === 0;

  return (
    <KanapDialog
      open={open}
      initialFocusRef={searchRef}
      title={t('pages.technologies.create.title')}
      onClose={onClose}
      onSave={manual ? createManual : onClose}
      saveLabel={manual ? t('common:buttons.create') : t('common:buttons.close')}
      saveDisabled={manual && (!draft.name.trim() || busy)}
      saveLoading={manual && busy}
      showCancel={manual}
    >
      <Stack spacing={1.5}>
        {error && <Alert severity="error">{error}</Alert>}
        {!manual && (
          <>
            <TextField
              variant="standard"
              inputRef={searchRef}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              // Enter saves a dialog, which here only closes it: the search answers while typing.
              onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
              placeholder={t('pages.technologies.create.searchPlaceholder')}
              inputProps={{ 'aria-label': t('pages.technologies.create.searchLabel') }}
            />
            <Box
              sx={[
                drawerAutocompleteListboxSx,
                {
                  // The shared secondary class is a line under the name. On the family, it sits on the name's line.
                  '& .kanap-autocomplete-option-secondary.kanap-catalog-family': {
                    mt: 0,
                    flex: '0 1 auto',
                    maxWidth: '50%',
                    minWidth: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    textAlign: 'right',
                  },
                },
                (theme) => ({
                  // The listbox padding belongs to autocomplete menus. This list stays flush, at the same height.
                  py: 0,
                  maxHeight: 320,
                  minWidth: 0,
                  overflowY: 'auto',
                  borderTop: `1px solid ${theme.palette.kanap.border.soft}`,
                }),
              ]}
            >
              {(entries.length > 0 || showNoMatch || (catalogQuery.isFetching && entries.length === 0)) && (
                <Box role="list" aria-label={t('pages.technologies.create.catalog')}>
                  {catalogQuery.isFetching && entries.length === 0 && (
                    <Box sx={{ py: 1.5, display: 'flex', justifyContent: 'center' }}><CircularProgress size={16} /></Box>
                  )}
                  {showNoMatch && (
                    <Typography sx={(theme) => ({ py: 1, fontSize: 13, color: theme.palette.kanap.text.tertiary })}>
                      {t('pages.technologies.create.noMatch')}
                    </Typography>
                  )}
                  {entries.map((entry) => (
                    <CatalogRow
                      key={entry.key}
                      entry={entry}
                      familyLabel={entry.kind === 'utility' ? t('pages.vulnerabilities.kinds.utility') : labelFor('technologyFamily', entry.family)}
                      busy={busy}
                      onAdopt={(item) => { void adopt(item); }}
                    />
                  ))}
                </Box>
              )}
              {adopted.length > 0 && (
                <>
                  <Box
                    component="div"
                    id={adoptedHeadingId}
                    sx={groupHeadingSx(entries.length === 0)}
                  >
                    {t('pages.technologies.create.alreadyHeading')}
                  </Box>
                  <Box role="list" aria-labelledby={adoptedHeadingId}>
                    {adopted.map((entry) => (
                      <CatalogRow
                        key={entry.key}
                        entry={{
                          key: entry.key,
                          name: entry.name,
                          editor: entry.editor,
                          family: entry.family,
                          hosting_type: null,
                          versions: 0,
                          latest_version: null,
                          completes: null,
                        }}
                        familyLabel={entry.kind === 'utility' ? t('pages.vulnerabilities.kinds.utility') : labelFor('technologyFamily', entry.family) || entry.family_label}
                        busy={busy}
                        adoptedReference={entry.reference}
                        onOpen={(reference) => { void finish(reference, entry.kind); }}
                      />
                    ))}
                  </Box>
                </>
              )}
              {(cveNames.length > 0 || cveFailed) && (
                <>
                  <Box component="div" id={cveHeadingId} sx={groupHeadingSx(entries.length === 0 && adopted.length === 0)}>
                    {t('pages.technologies.create.cveHeading')}
                  </Box>
                  {cveFailed ? (
                    <Typography sx={(theme) => ({ px: 0.5, py: 0.75, fontSize: 13, color: theme.palette.kanap.text.tertiary })}>
                      {t('workspace.technology.cveNames.searchFailed')}
                    </Typography>
                  ) : (
                    <Box role="list" aria-labelledby={cveHeadingId}>
                      {cveNames.map((offer) => (
                        <CatalogRow
                          key={`${offer.vendor}/${offer.product}`}
                          entry={{
                            key: offer.product,
                            name: offer.name,
                            editor: offer.editor,
                            family: null,
                            hosting_type: null,
                            versions: 0,
                            latest_version: null,
                            completes: null,
                          }}
                          count={t('workspace.technology.cveNames.optionCount', { count: offer.cve_count })}
                          busy={busy}
                          adoptedReference={offer.technology?.reference}
                          onAdopt={() => { void createFromCveName(offer); }}
                          onOpen={(reference) => { void finish(reference); }}
                        />
                      ))}
                    </Box>
                  )}
                </>
              )}
            </Box>
            <Box
              component="button"
              type="button"
              onClick={() => { setManual(true); setDraft((prev) => ({ ...prev, name: search.trim() })); }}
              sx={(theme) => ({
                alignSelf: 'flex-start',
                border: 0,
                p: 0,
                bgcolor: 'transparent',
                color: theme.palette.kanap.teal,
                font: 'inherit',
                fontSize: 13,
                cursor: 'pointer',
              })}
            >
              {t('pages.technologies.create.manualLink')}
            </Box>
          </>
        )}
        {manual && (
          <>
            <PropertyRow label={t('workspace.technology.fields.name')} required>
              <TextField
                variant="standard"
                value={draft.name}
                onChange={(event) => { setNameTaken(false); setDraft((prev) => ({ ...prev, name: event.target.value })); }}
                placeholder={t('workspace.technology.placeholders.name')}
                error={nameTaken}
                helperText={nameTaken ? t('workspace.technology.messages.duplicateName') : undefined}
                inputProps={{ 'aria-label': t('workspace.technology.fields.name') }}
                fullWidth
              />
            </PropertyRow>
            <PropertyRow label={t('workspace.technology.fields.family')}>
              <Select
                variant="standard"
                value={draft.family}
                displayEmpty
                onChange={(event) => setDraft((prev) => ({ ...prev, family: String(event.target.value) }))}
                SelectDisplayProps={{ 'aria-label': t('workspace.technology.fields.family') } as React.HTMLAttributes<HTMLDivElement>}
                fullWidth
              >
                <MenuItem value="" sx={drawerMenuItemSx}>{t('common:selects.notSet')}</MenuItem>
                {offeredCatalogOptions(byField.technologyFamily).map((option) => (
                  <MenuItem key={option.code} value={option.code} sx={drawerMenuItemSx}>{option.label}</MenuItem>
                ))}
              </Select>
            </PropertyRow>
            <PropertyRow label={t('workspace.technology.fields.editor')}>
              <EditorField
                value={draft.editor}
                onChange={(value) => setDraft((prev) => ({ ...prev, editor: value }))}
                placeholder={t('workspace.technology.placeholders.editor')}
              />
            </PropertyRow>
            <PropertyRow label={t('workspace.technology.fields.hostingType')}>
              <Select
                variant="standard"
                value={hostingType}
                displayEmpty
                onChange={(event) => setDraft((prev) => ({ ...prev, hosting_type: String(event.target.value) }))}
                SelectDisplayProps={{ 'aria-label': t('workspace.technology.fields.hostingType') } as React.HTMLAttributes<HTMLDivElement>}
                fullWidth
              >
                {hostingTypes.map((option) => (
                  <MenuItem key={option.code} value={option.code} sx={drawerMenuItemSx}>{option.label}</MenuItem>
                ))}
              </Select>
            </PropertyRow>
            <Box component="button" type="button" onClick={() => { setManual(false); setError(null); setNameTaken(false); }} sx={linkSx}>
              {t('pages.technologies.create.backToCatalog')}
            </Box>
          </>
        )}
      </Stack>
    </KanapDialog>
  );
}
