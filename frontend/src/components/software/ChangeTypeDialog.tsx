import React from 'react';
import { Box, FormControlLabel, LinearProgress, MenuItem, Radio, RadioGroup, Select, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useAuth } from '../../auth/AuthContext';
import useItOpsEnumOptions from '../../hooks/useItOpsEnumOptions';
import { drawerMenuItemSx, drawerSelectSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { catalogOptionLabel, offeredCatalogOptions } from '../../utils/catalogOffered';
import type { SoftwareKind } from '../../utils/softwareKind';
import { KanapDialog, PropertyRow } from '../design';
import { useNotify } from '../notify/NotifyProvider';
import {
  changeType, invalidateSoftware, previewTypeChange,
  type TypeChangeCounts, type TypeChangeItem, type TypeChangePreview, type TypeChangeRefusal, type TypeChangeResult,
} from './changeType';

const KINDS: readonly SoftwareKind[] = ['application', 'technology', 'utility'];

/** Values of the record itself: there is one of each, so no count is said. */
const FIELDS = new Set(['description', 'criticality', 'recovery', 'support_notes', 'notes', 'family', 'hosting_type', 'replaced_by', 'predecessor', 'history', 'former_reference']);

/** The counts of several records in one; `hiddenFromReader` when a module the person cannot read holds some. */
function sum(counts: TypeChangeCounts[]) {
  const totals = new Map<string, number>();
  let hiddenFromReader = false;
  for (const one of counts) {
    for (const [key, value] of Object.entries(one)) {
      if (value === null) hiddenFromReader = true;
      else if (value > 0) totals.set(key, (totals.get(key) ?? 0) + value);
    }
  }
  return { totals, hiddenFromReader };
}

/** "Responsables (2), contrats (1), famille": what is counted has its count. */
function named({ totals, hiddenFromReader }: ReturnType<typeof sum>, t: TFunction): string[] {
  return [
    ...Array.from(totals, ([key, count]) => {
      const label = t(`it:softwareType.parts.${key}`);
      return FIELDS.has(key) ? label : t('it:softwareType.counted', { label, count });
    }),
    ...(hiddenFromReader ? [t('it:softwareType.unseen')] : []),
  ];
}

/** Why a record keeps its type, in one sentence. */
function refusalText({ reason, count, fields, files, message }: TypeChangeRefusal, to: SoftwareKind, t: TFunction): string {
  if (reason === 'other' && message) return message;
  return t(`it:softwareType.refusals.${reason}`, {
    count,
    space: t(`it:softwareType.refusals.space.${to === 'application' ? 'application' : 'record'}`),
    fields: (fields ?? []).map((field) => t(`it:softwareType.fields.${field}`)).join(', '),
    files: (files ?? []).join(', '),
  });
}

function Refusals({ items, to, single, t }: { items: Array<Pick<TypeChangePreview, 'id' | 'reference' | 'name' | 'refusals'>>; to: SoftwareKind; single: boolean; t: TFunction }) {
  return (
    <Box role="alert" sx={{ mt: 2 }}>
      <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{t('it:softwareType.refused', { count: items.length })}</Typography>
      <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5, fontSize: 13, color: 'kanap.text.secondary' }}>
        {items.flatMap((item) => item.refusals.map((refusal) => (
          <li key={`${item.id}:${refusal.reason}`}>
            {!single && <Box component="span" sx={{ color: 'kanap.text.primary' }}>{[item.reference, item.name].filter(Boolean).join(' ')}{' · '}</Box>}
            {refusalText(refusal, to, t)}
          </li>
        )))}
      </Box>
    </Box>
  );
}

/** What the change does to the records it takes, one line per fate. */
function Effects({ previews, to, t }: { previews: TypeChangePreview[]; to: SoftwareKind; t: TFunction }) {
  // The applications that are one software become one record: what stays on it is said once.
  const records = previews.filter((preview, at) => !previews.slice(0, at).some(({ id }) => preview.joined_with.some((other) => other.id === id)));
  const total = (of: (preview: TypeChangePreview) => number | null, from = previews) => from.reduce((n, preview) => n + (of(preview) ?? 0), 0);
  const onRecords = (of: (kept: TypeChangePreview['kept']) => number | null) => total((preview) => of(preview.kept), records);
  const leavesApplication = previews.some(({ kind }) => kind === 'application');
  const kept = [
    t('it:softwareType.kept.versions', { count: onRecords((k) => k.versions) }),
    t('it:softwareType.kept.servers', { count: onRecords((k) => k.servers) }),
    ...(previews.every(({ kept: k }) => k.vulnerabilities === null) ? [] : [t('it:softwareType.kept.vulnerabilities', { count: onRecords((k) => k.vulnerabilities) })]),
    ...(onRecords((k) => k.applications) > 0 ? [t('it:softwareType.kept.applications', { count: onRecords((k) => k.applications) })] : []),
    ...(leavesApplication || previews.some(({ adds }) => adds) ? [] : [t('it:softwareType.kept.history')]),
  ];
  const hidden = named(sum(previews.map((preview) => preview.hidden)), t);
  const moved = named(sum(previews.map((preview) => preview.moved)), t);
  const lost = [
    ...named(sum(previews.map((preview) => preview.lost)), t),
    ...(leavesApplication ? [t('it:softwareType.lostWithApplication')] : []),
  ];
  const deployments = total((preview) => preview.deployments);
  const documents = total((preview) => preview.unlinked.managed_documents);
  const together = records.filter(({ joined_with }) => joined_with.length > 0);
  const renamed = previews.filter(({ new_name }) => new_name);
  const joined = (same: boolean) => previews.flatMap(({ joins, adds }) => (joins && !!adds === same ? [[joins.reference, joins.name].filter(Boolean).join(' ')] : []));
  const [ofItsName, ofItsProduct] = [joined(false), joined(true)];
  const added = (['versions', 'servers'] as const).flatMap((key) => {
    const count = total(({ adds }) => adds?.[key] ?? 0);
    return count > 0 ? [t(`it:softwareType.kept.${key}`, { count })] : [];
  });
  const toComplete = Array.from(new Set(previews.flatMap((preview) => preview.to_complete))).filter((key) => key !== 'family');
  const rows: Array<[string, React.ReactNode]> = [
    ...(together.length ? [['together', together.map(({ name, joined_with, new_reference }) => (
      t('it:softwareType.together', { names: [name, ...joined_with.map((other) => other.name)].join(', '), reference: new_reference }))).join(' ')] as [string, string]] : []),
    ...(renamed.length ? [['name', previews.length === 1
      ? t('it:softwareType.newName.one', { name: renamed[0].new_name })
      : renamed.map(({ name, new_name }) => t('it:softwareType.newName.several', { from: name, to: new_name })).join(', ')] as [string, string]] : []),
    ...(ofItsName.length + ofItsProduct.length ? [['joins', [
      ...(ofItsName.length ? [t('it:softwareType.joins', { count: ofItsName.length, names: ofItsName.join(', ') })] : []),
      ...(ofItsProduct.length ? [t('it:softwareType.joinsSame', { count: ofItsProduct.length, names: ofItsProduct.join(', ') })] : []),
    ].join(' · ')] as [string, string]] : []),
    ...(added.length ? [['adds', added.join(', ')] as [string, string]] : []),
    ['kept', kept.join(', ')],
    ...(moved.length ? [[to === 'application' ? 'movedToApplication' : 'movedToRecord', moved.join(', ')] as [string, string]] : []),
    ...(deployments > 0 ? [['created', t('it:softwareType.deployments', { count: deployments })] as [string, string]] : []),
    ...(hidden.length ? [['hidden', hidden.join(', ')] as [string, string]] : []),
    ...(documents > 0 ? [['unfiled', t('it:softwareType.documents', { count: documents })] as [string, string]] : []),
    ['lost', lost.length ? lost.join(', ') : t('it:softwareType.nothing')],
    ...(toComplete.length ? [['toComplete', toComplete.map((key) => t(`it:softwareType.complete.${key}`)).join(', ')] as [string, string]] : []),
  ];
  const [only] = previews;
  const reference = previews.length > 1
    ? t('it:softwareType.reference.several')
    : only.new_reference
      ? t(`it:softwareType.reference.${only.lost.former_reference ? 'gone' : 'one'}`, { from: only.reference, to: only.new_reference })
      : t('it:softwareType.reference.new', { from: only.reference });
  return (
    <Box
      component="dl"
      data-testid="type-change-effects"
      sx={{ m: 0, mt: 2, display: 'grid', gridTemplateColumns: 'minmax(96px, max-content) minmax(0, 1fr)', columnGap: 2, rowGap: 0.75, fontSize: 13, '& dt': { color: 'kanap.text.secondary', maxWidth: 170 }, '& dd': { m: 0, overflowWrap: 'anywhere' } }}
    >
      {rows.map(([key, text]) => (
        <React.Fragment key={key}>
          <dt>{t(`it:softwareType.rows.${key}`)}</dt>
          <dd>{text}</dd>
        </React.Fragment>
      ))}
      <dt>{t('it:softwareType.rows.reference')}</dt>
      <Box component="dd" sx={previews.length === 1 ? { fontVariantNumeric: 'tabular-nums' } : undefined}>{reference}</Box>
    </Box>
  );
}

export type ChangeTypeDialogProps = {
  /** One or several records. They may be of several types: one that has the type chosen already is left as it is. */
  items: TypeChangeItem[];
  /** The type chosen when the window opens; none by default. */
  initialType?: SoftwareKind;
  /** The application the one record joins (« Réunir » on its page): the window says a merge, and no type is chosen. */
  application?: string;
  open: boolean;
  onClose: () => void;
  /** Once changed, before the notice that offers Undo. */
  onChanged: (result: TypeChangeResult) => void;
  /** Once taken back from the notice: a list on screen is read again. An open record follows its address by itself. */
  onUndone?: () => void;
};

/**
 * "Change type" of a technology, a utility or an application, one or several at once: the types the
 * person may give, what the change keeps, hides, moves and loses, and what refuses it. The change is
 * undone from its notice, except when it deletes an application or joins one: the window says it first.
 */
export default function ChangeTypeDialog({ items, initialType, application, open, onClose, onChanged, onUndone }: ChangeTypeDialogProps) {
  const { t } = useTranslation(['it', 'common']);
  const queryClient = useQueryClient();
  const notify = useNotify();
  const { hasLevel } = useAuth();
  const { byField } = useItOpsEnumOptions();
  const [to, setTo] = React.useState<SoftwareKind | null>(null);
  const [family, setFamily] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const familyId = React.useId();
  React.useEffect(() => {
    if (!open) return;
    setTo(initialType ?? null);
    setFamily('');
    setError(null);
  }, [open, initialType]);

  const single = items.length === 1;
  const current = items.length > 0 && items.every(({ kind }) => kind === items[0].kind) ? items[0].kind : null;
  const offered = KINDS.filter((kind) => kind === current || kind !== 'application' || hasLevel('applications', 'member'));

  const joining = to === 'application' && application ? { application } : {};
  const query = useQuery({
    queryKey: ['software-type-preview', to, application, items.map(({ kind, id }) => `${kind}:${id}`)],
    queryFn: () => previewTypeChange(to!, items, joining),
    enabled: open && to !== null,
    staleTime: 0,
    gcTime: 0,
  });
  const previews = to ? query.data : undefined;
  const refused = previews?.filter(({ refusals }) => refusals.length > 0) ?? [];
  const accepted = previews?.filter(({ refusals }) => refusals.length === 0) ?? [];
  const waiting = accepted.filter(({ to_complete }) => to_complete.includes('family'));
  const needsFamily = waiting.length > 0;
  const deletesApplications = accepted.filter(({ kind }) => kind === 'application').length;
  const joins = accepted.filter((preview) => preview.joins).length;

  const undo = async (bodies: TypeChangeResult['undo']) => {
    let kept: TypeChangeResult['refused'] = [];
    try {
      for (const body of bodies) kept = [...kept, ...(await changeType(body.to, body.items)).refused];
      if (kept.length > 0) notify({ tone: 'info', message: t('it:softwareType.undoRefused', { count: kept.length }) });
    } catch (err) {
      notify({ tone: 'info', message: getApiErrorMessage(err, t, t('it:softwareType.undoFailed')) });
    }
    await invalidateSoftware(queryClient, 'active');
    onUndone?.();
  };

  const save = async () => {
    if (!to || saving) return;
    setSaving(true);
    setError(null);
    try {
      // The ones refused in the preview are not sent: they would only be refused again.
      const result = await changeType(to, accepted.map(({ kind, id, to_complete }) => ({ kind, id, ...(to_complete.includes('family') ? { family } : {}) })), joining);
      if (result.changed.length === 0) {
        setError(result.refused[0]?.refusals[0] ? refusalText(result.refused[0].refusals[0], to, t) : t('it:softwareType.failed'));
        void query.refetch();
        return;
      }
      await invalidateSoftware(queryClient, 'none');
      onClose();
      onChanged(result);
      const [first] = result.changed;
      const left = refused.length + result.refused.length;
      notify({
        message: [
          application
            ? t('it:softwareType.merge.done', { reference: first.reference })
            : result.changed.length === 1
              ? t(`it:softwareType.done.${to}`, { name: first.name, reference: first.reference })
              : t('it:softwareType.doneSeveral', { count: result.changed.length }),
          ...(left > 0 ? [t('it:softwareType.left', { count: left })] : []),
        ].join(' '),
        ...(result.undo.length > 0 ? { undo: () => undo(result.undo) } : {}),
      });
    } catch (err) {
      setError(getApiErrorMessage(err, t, t('it:softwareType.failed')));
      void query.refetch();
    } finally {
      setSaving(false);
    }
  };

  const families = offeredCatalogOptions(byField.technologyFamily).filter((option) => option.code !== 'operating_system');
  return (
    <KanapDialog
      open={open}
      title={single ? t(application ? 'it:softwareType.merge.title' : 'it:softwareType.title', { name: items[0].name }) : t('it:softwareType.titleSeveral', { count: items.length })}
      onClose={onClose}
      closeDisabled={saving}
      onSave={save}
      saveLabel={application ? t('it:applicationSoftware.merge') : to ? t(`it:softwareType.save.${to}`) : t('it:softwareType.choose')}
      saveDisabled={!to || query.isFetching || accepted.length === 0 || (needsFamily && !family) || saving}
      saveLoading={saving}
      notice={error ? <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger' }}>{error}</Typography> : undefined}
    >
      {!application && (
        <RadioGroup
          aria-label={t('it:softwareType.choose')}
          value={to ?? ''}
          onChange={(event) => { setTo(event.target.value as SoftwareKind); setError(null); }}
        >
          {offered.map((kind) => (
            <FormControlLabel
              key={kind}
              value={kind}
              disabled={kind === current || saving}
              control={<Radio size="small" sx={{ py: 0.25 }} />}
              sx={{ alignItems: 'flex-start', mr: 0, mb: 1 }}
              label={(
                <>
                  <Typography component="span" sx={{ display: 'block', fontSize: 13, fontWeight: 500, lineHeight: 1.7 }}>
                    {t(`it:softwareType.types.${kind}`)}
                    {kind === current && <Box component="span" sx={{ fontWeight: 400 }}>{` ${t('it:softwareType.current')}`}</Box>}
                  </Typography>
                  <Typography component="span" sx={{ display: 'block', fontSize: 13, color: 'kanap.text.secondary' }}>{t(`it:softwareType.meaning.${kind}`)}</Typography>
                </>
              )}
            />
          ))}
        </RadioGroup>
      )}
      {to && query.isLoading && <LinearProgress sx={{ mt: 2 }} />}
      {to && query.isError && (
        <Typography role="alert" sx={{ mt: 2, fontSize: 13, color: 'kanap.danger' }}>{getApiErrorMessage(query.error, t, t('it:softwareType.previewFailed'))}</Typography>
      )}
      {to && refused.length > 0 && <Refusals items={refused} to={to} single={single} t={t} />}
      {to && accepted.length > 0 && (
        <>
          {needsFamily && (
            <PropertyRow label={<span id={familyId}>{t('it:workspace.technology.fields.family')}</span>} required sx={{ mt: 2 }}>
              <Select
                variant="standard"
                fullWidth
                displayEmpty
                value={family}
                disabled={saving}
                onChange={(event) => setFamily(event.target.value)}
                sx={drawerSelectSx}
                SelectDisplayProps={{ 'aria-labelledby': familyId } as React.HTMLAttributes<HTMLDivElement>}
              >
                <MenuItem value="" disabled sx={drawerMenuItemSx}>{t('it:softwareType.familyPlaceholder')}</MenuItem>
                {families.map((option) => <MenuItem key={option.code} value={option.code} sx={drawerMenuItemSx}>{catalogOptionLabel(option, t)}</MenuItem>)}
              </Select>
              {/* The others keep the family they have. */}
              {waiting.length < accepted.length && (
                <Typography sx={{ mt: 0.5, fontSize: 12, color: 'kanap.text.secondary', overflowWrap: 'anywhere' }}>
                  {t('it:softwareType.familyFor', { names: waiting.map(({ reference, name }) => [reference, name].filter(Boolean).join(' ')).join(', ') })}
                </Typography>
              )}
            </PropertyRow>
          )}
          <Effects previews={accepted} to={to} t={t} />
          {deletesApplications > 0
            ? <Typography sx={{ mt: 2, fontSize: 13, fontWeight: 500 }}>{t('it:softwareType.deletesApplication', { count: deletesApplications })}</Typography>
            : joins > 0 ? <Typography sx={{ mt: 2, fontSize: 13, fontWeight: 500 }}>{application ? t('it:softwareType.merge.forGood') : t('it:softwareType.joinsForGood', { count: joins })}</Typography>
            : accepted.some(({ undoable }) => !undoable) && (
              <Typography sx={{ mt: 2, fontSize: 13, color: 'kanap.text.secondary' }}>{t('it:softwareType.notUndoable')}</Typography>
            )}
        </>
      )}
    </KanapDialog>
  );
}
