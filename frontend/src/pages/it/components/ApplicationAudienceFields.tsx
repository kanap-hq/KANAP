import React from 'react';
import { Box, MenuItem, Select } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { PropertyRow } from '../../../components/design';
import MultiChoiceField, { lookupFieldProps } from '../../../components/fields/MultiChoiceField';
import { fetchLookupByIds, lookupIdsKey, useLookupPicker } from '../../../hooks/useLookupPicker';
import { useLocale } from '../../../i18n/useLocale';
import { drawerFieldValueSx, drawerMenuItemSx, drawerSelectSx } from '../../../theme/formSx';
import DeferredTextField from './DeferredTextField';
import ApplicationCompanyRemovalDialog, { type CompanyRemoval } from './ApplicationCompanyRemovalDialog';

/** The audience of an application as the server stores and replaces it, in one piece. */
export type ApplicationAudience = { all_companies: boolean; company_ids: string[]; department_ids: string[] };

/** The row "Whole group" of the companies list: a mode, never an id sent to the server. */
const ALL_ID = '__all_companies__';

type CompanyOption = { id: string; name: string };
type DepartmentOption = { id: string; name: string; company_id?: string | null };

/**
 * What a save answers when it did not write because the removal of a company changes other records:
 * the thread to show. `ApplicationAudienceFields` then asks, and saves again with its fingerprint.
 */
export type AudienceSaveResult = { removal: CompanyRemoval } | void;

const NAMES_STALE_MS = 5 * 60_000;

/** Names in alphabetical order, as the applications list shows them. */
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

/**
 * The "Companies" and "Departments" fields of an application's properties panel. The departments
 * offered are those of the companies chosen; "Whole group" stands for every company, present and
 * to come. Every tick replaces the whole audience through `onSave`, which tells the person of a
 * refusal and leaves the saved value as it was: the fields show the choice meanwhile, and the
 * saved value again when the save ends without changing it. A removal that changes other records
 * is not written until the person has read what it takes with it (`ApplicationCompanyRemovalDialog`).
 *
 * With the whole group, the list shows every company ticked: unticking one chooses all the others.
 *
 * An application is used by the whole group or by one company at least. Unticking everything ("None",
 * "Whole group" or the last company) writes nothing: the companies ticked from there are saved
 * together when the list closes, so the departments of each one stay and the removal is asked once.
 * Closed without a company, the field shows the saved value again and says why.
 */
export default function ApplicationAudienceFields({
  saved,
  canManage,
  onSave,
}: {
  saved: ApplicationAudience;
  canManage: boolean;
  onSave: (next: ApplicationAudience, removalFingerprint?: string) => Promise<AudienceSaveResult>;
}) {
  const { t } = useTranslation(['it', 'common']);
  const [pending, setPending] = React.useState<ApplicationAudience | null>(null);
  const [review, setReview] = React.useState<{ next: ApplicationAudience; removal: CompanyRemoval; changed: boolean } | null>(null);
  const [working, setWorking] = React.useState(false);
  const latestSave = React.useRef(0);
  // Everything was unticked: the companies ticked since, saved when the list closes.
  const [draft, setDraft] = React.useState<string[] | null>(null);
  // The companies chosen when the list opened or since: they stay listed, whatever becomes of them.
  const [listed, setListed] = React.useState<CompanyOption[]>([]);
  // The list closed without a company: the field says that nothing changed, until it opens again.
  const [unchanged, setUnchanged] = React.useState(false);
  const shown = pending ?? saved;
  const wholeGroup = shown.all_companies && draft === null;
  React.useEffect(() => { setUnchanged(false); }, [saved]);

  const save = React.useCallback(async (next: ApplicationAudience, fingerprint?: string) => {
    const mine = ++latestSave.current;
    setPending(next);
    setWorking(true);
    let asked: CompanyRemoval | undefined;
    try {
      const result = await onSave(next, fingerprint);
      asked = result ? result.removal : undefined;
    } finally {
      setWorking(false);
      // A thread to read keeps the choice and opens the window (a thread that moved says so); else the save is over.
      if (asked) setReview({ next, removal: asked, changed: !!fingerprint });
      else {
        setReview(null);
        if (latestSave.current === mine) setPending(null);
      }
    }
  }, [onSave]);
  // Cancel or Escape: nothing is written and the field shows the saved value again.
  const dropReview = () => {
    latestSave.current += 1;
    setReview(null);
    setPending(null);
  };

  const manyCompanies = shown.all_companies || shown.company_ids.length > 1;
  const hasCompanies = shown.all_companies || shown.company_ids.length > 0;

  const allOption = React.useMemo<CompanyOption>(() => ({ id: ALL_ID, name: t('workspace.application.ownership.wholeGroup') }), [t]);
  const companyPicker = useLookupPicker<CompanyOption>({
    endpoint: '/companies/lookup',
    value: draft ?? (shown.all_companies ? [] : shown.company_ids),
  });
  // One company: its own departments (`company_id`). Several: those of the companies chosen
  // (`company_ids`, joined by commas). The whole group: all. The list is also kept below to the
  // companies chosen, so it stays right while the server ignores `company_ids`.
  const departmentScope = React.useMemo(() => {
    if (shown.all_companies) return {};
    if (shown.company_ids.length === 1) return { company_id: shown.company_ids[0] };
    if (shown.company_ids.length > 1) return { company_ids: [...shown.company_ids].sort().join(',') };
    return {};
  }, [shown.all_companies, shown.company_ids]);
  const departmentPicker = useLookupPicker<DepartmentOption>({
    endpoint: '/departments/lookup',
    scope: departmentScope,
    enabled: hasCompanies,
    value: shown.department_ids,
  });

  const chosenDepartments = React.useMemo(() => new Set(shown.department_ids), [shown.department_ids]);
  const offeredDepartments = React.useMemo(() => {
    const chosenCompanies = new Set(shown.company_ids);
    return departmentPicker.options.filter((option) => chosenDepartments.has(option.id)
      || shown.all_companies
      || (!!option.company_id && chosenCompanies.has(option.company_id)));
  }, [chosenDepartments, departmentPicker.options, shown.all_companies, shown.company_ids]);

  // The names of the companies of the departments listed, for the field text and the list's groups.
  const nameIds = React.useMemo(
    () => Array.from(new Set(offeredDepartments.map((option) => option.company_id).filter((id): id is string => !!id))).sort(),
    [offeredDepartments],
  );
  const namesQuery = useQuery({
    queryKey: lookupIdsKey('/companies/lookup', nameIds),
    queryFn: ({ signal }) => fetchLookupByIds<CompanyOption>('/companies/lookup', nameIds, signal),
    enabled: manyCompanies && nameIds.length > 0,
    staleTime: NAMES_STALE_MS,
  });
  const companyNames = React.useMemo(() => new Map((namesQuery.data ?? []).map((company) => [company.id, company.name])), [namesQuery.data]);
  const companyNameOf = (option: DepartmentOption) => (option.company_id ? companyNames.get(option.company_id) ?? '' : '');
  const departmentLabel = (option: DepartmentOption) => {
    const company = manyCompanies ? companyNameOf(option) : '';
    return company ? `${option.name} · ${company}` : option.name ?? '';
  };
  // The values in the field: companies by name, departments by company then by name.
  const companyLabel = (option: CompanyOption) => companyPicker.label(option, (company) => company.name ?? '');
  const chosenCompanies = [...companyPicker.selected].sort((a, b) => byName(companyLabel(a), companyLabel(b)));
  const chosenDepartmentRows = [...departmentPicker.selected]
    .sort((a, b) => byName(companyNameOf(a), companyNameOf(b)) || byName(a.name ?? '', b.name ?? ''));
  const departmentOptions = [
    ...offeredDepartments.filter((option) => chosenDepartments.has(option.id)),
    ...offeredDepartments.filter((option) => !chosenDepartments.has(option.id))
      .sort((a, b) => companyNameOf(a).localeCompare(companyNameOf(b))),
  ];

  // The rows of the companies list: the page read, in its order, then the others by name. A tick
  // never moves a row.
  const companyRows = React.useMemo(() => {
    const rows = new Map(companyPicker.results.map((option) => [option.id, option]));
    [...companyPicker.options, ...listed]
      .sort((a, b) => byName(a.name ?? '', b.name ?? ''))
      .forEach((option) => { if (!rows.has(option.id)) rows.set(option.id, option); });
    return [...rows.values()];
  }, [companyPicker.options, companyPicker.results, listed]);

  const companyListProps = lookupFieldProps(companyPicker.autocomplete);
  const saveCompanies = (companyIds: string[]) => {
    const companyOfDepartment = new Map(departmentPicker.selected.map((option) => [option.id, option.company_id]));
    // A company removed takes its departments with it, in the same save.
    void save({
      all_companies: false,
      company_ids: companyIds,
      department_ids: shown.department_ids.filter((id) => {
        const companyId = companyOfDepartment.get(id);
        return !companyId || companyIds.includes(companyId);
      }),
    });
  };
  const openCompanies = () => {
    setUnchanged(false);
    setListed(companyPicker.selected);
    companyListProps.onOpen();
  };
  const closeCompanies = () => {
    companyListProps.onClose();
    if (draft === null) return;
    setDraft(null);
    setUnchanged(draft.length === 0);
    const asSaved = !shown.all_companies && draft.length === shown.company_ids.length && draft.every((id) => shown.company_ids.includes(id));
    if (draft.length > 0 && !asSaved) saveCompanies(draft);
  };
  const keepListed = (options: CompanyOption[]) => setListed((prev) => [...prev, ...options]);
  const chooseNone = () => {
    keepListed(companyPicker.selected);
    setDraft([]);
  };
  const chooseWholeGroup = () => {
    keepListed(companyPicker.selected);
    setDraft(null);
    if (!shown.all_companies) void save({ all_companies: true, company_ids: [], department_ids: shown.department_ids });
  };
  const chooseCompanies = (companyIds: string[]) => {
    if (draft !== null || companyIds.length === 0) setDraft(companyIds);
    else saveCompanies(companyIds);
  };
  const changeCompanies = (next: CompanyOption[]) => {
    const ticked = new Set(next.map((option) => option.id));
    if (wholeGroup) {
      if (!ticked.has(ALL_ID)) {
        chooseNone();
        return;
      }
      const removed = companyRows.filter((option) => !ticked.has(option.id));
      if (removed.length === 0) return;
      keepListed(removed);
      // Every company the application holds, not the page read: the disabled ones are among them. A
      // company created since the page opened is listed ticked: it stays too.
      const companyIds = new Set([...saved.company_ids, ...companyRows.map((option) => option.id)]);
      removed.forEach((option) => companyIds.delete(option.id));
      chooseCompanies([...companyIds]);
      return;
    }
    if (ticked.has(ALL_ID)) {
      chooseWholeGroup();
      return;
    }
    companyPicker.remember(next);
    keepListed(companyPicker.selected.filter((option) => !ticked.has(option.id)));
    chooseCompanies(next.map((option) => option.id));
  };

  return (
    <>
      {review && (
        <ApplicationCompanyRemovalDialog
          removal={review.removal}
          changed={review.changed}
          working={working}
          onConfirm={() => { void save(review.next, review.removal.fingerprint ?? undefined); }}
          onCancel={dropReview}
        />
      )}
      <PropertyRow label={t('workspace.application.ownership.companies')}>
        <MultiChoiceField<CompanyOption>
          {...companyListProps}
          onOpen={openCompanies}
          onClose={closeCompanies}
          onChooseAll={chooseWholeGroup}
          onChooseNone={chooseNone}
          options={[allOption, ...companyRows]}
          value={!wholeGroup ? chosenCompanies : companyPicker.open ? [allOption, ...companyRows] : [allOption]}
          onChange={changeCompanies}
          // The field reads "Whole group" alone, whatever rows the list shows ticked.
          getValueLabel={(option) => (option.id === ALL_ID ? option.name : wholeGroup ? [] : companyLabel(option))}
          // Its companies are known once the choice of the whole group is saved.
          getOptionDisabled={(option) => wholeGroup && !saved.all_companies && option.id !== ALL_ID}
          getOptionLabel={(option) => (option.id === ALL_ID ? option.name : companyLabel(option))}
          getOptionKey={(option) => option.id}
          getOptionFirst={(option) => option.id === ALL_ID}
          getOptionHint={(option) => (option.id === ALL_ID ? t('workspace.application.ownership.wholeGroupHint') : null)}
          placeholder={draft ? t('workspace.application.ownership.chooseCompany') : t('common:selects.notSet')}
          helperText={unchanged ? <span role="status">{t('workspace.application.ownership.companyRequired')}</span> : undefined}
          ariaLabel={t('workspace.application.ownership.companies')}
          size="small"
          sx={drawerFieldValueSx}
          disabled={!canManage || companyPicker.hydrating}
        />
      </PropertyRow>
      <PropertyRow label={t('workspace.application.ownership.departments')}>
        <MultiChoiceField<DepartmentOption>
          {...lookupFieldProps(departmentPicker.autocomplete)}
          options={departmentOptions}
          value={chosenDepartmentRows}
          onChange={(next) => {
            departmentPicker.remember(next);
            void save({ ...shown, department_ids: next.map((option) => option.id) });
          }}
          getOptionLabel={(option) => departmentPicker.label(option, departmentLabel)}
          getOptionKey={(option) => option.id}
          // A chosen row names its company; the others sit under their company's header.
          renderOption={(option, state) => (state.selected ? departmentPicker.label(option, departmentLabel) : option.name)}
          groupBy={manyCompanies ? (option) => companyNameOf(option) : undefined}
          placeholder={hasCompanies ? t('common:selects.allDepartments') : t('common:selects.notSet')}
          ariaLabel={t('workspace.application.ownership.departments')}
          size="small"
          sx={drawerFieldValueSx}
          disabled={!canManage || !hasCompanies || draft !== null || departmentPicker.hydrating}
        />
      </PropertyRow>
    </>
  );
}

/**
 * The number of users, one quiet line under the departments: it opens the calculation method and,
 * for a manual count, the value.
 */
export function ApplicationUsersCount({
  applicationId,
  mode,
  override,
  derived,
  noDepartmentHeadcount,
  canManage,
  onPatch,
}: {
  applicationId: string;
  mode: string | null;
  override: number | null;
  derived: number | null | undefined;
  /** Departments are chosen and none holds a headcount: the count is 0 for that reason. */
  noDepartmentHeadcount: boolean;
  canManage: boolean;
  onPatch: (patch: { users_mode?: string; users_override?: number | null }, applicationId?: string) => Promise<void>;
}) {
  const { t } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const [open, setOpen] = React.useState(false);
  const manual = mode === 'manual';
  const count = Number((manual ? override : derived) || 0);
  // A record just created is on screen before its count is read: the line keeps its place, without a number.
  const unread = !manual && derived === undefined;

  return (
    <>
      <Box
        component="button"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        sx={(theme) => ({
          display: 'block',
          border: 0,
          p: 0,
          mt: '4px',
          visibility: unread ? 'hidden' : 'visible',
          bgcolor: 'transparent',
          font: 'inherit',
          fontSize: 12,
          color: theme.palette.kanap.text.secondary,
          cursor: 'pointer',
          textAlign: 'left',
          '&:hover': { color: theme.palette.kanap.text.primary },
        })}
      >
        {t('workspace.application.ownership.usersCount', { count, formattedCount: count.toLocaleString(locale) })}
      </Box>
      {!manual && !unread && !derived && noDepartmentHeadcount && (
        <Box sx={(theme) => ({ fontSize: 11, color: theme.palette.kanap.text.tertiary })}>
          {t('workspace.application.ownership.usersNoDepartmentHeadcount')}
        </Box>
      )}
      {open && (
        <>
          <PropertyRow label={t('workspace.application.ownership.calculationMethod')}>
            <Select
              value={manual ? 'manual' : 'it_users'}
              onChange={(event) => { void onPatch({ users_mode: event.target.value }); }}
              variant="standard"
              disabled={!canManage}
              sx={drawerSelectSx}
            >
              <MenuItem value="it_users" sx={drawerMenuItemSx}>{t('workspace.application.ownership.derived')}</MenuItem>
              <MenuItem value="manual" sx={drawerMenuItemSx}>{t('workspace.application.ownership.manualMethod')}</MenuItem>
            </Select>
          </PropertyRow>
          {manual && (
            <PropertyRow label={t('workspace.application.ownership.manualUsers')}>
              <DeferredTextField
                value={override == null ? '' : String(override)}
                resetKey={applicationId}
                onSave={(value) => onPatch({ users_override: value === '' ? null : Number(value) }, applicationId)}
                type="number"
                variant="standard"
                size="small"
                fullWidth
                disabled={!canManage}
                sx={drawerFieldValueSx}
              />
            </PropertyRow>
          )}
        </>
      )}
    </>
  );
}
