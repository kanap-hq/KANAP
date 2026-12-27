import React from 'react';
import { Box, Checkbox, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow } from '../../../components/design';
import DateEUField from '../../../components/fields/DateEUField';
import { RelationRef } from '../../../components/workspace/RelationsTable';
import { drawerFieldValueSx } from '../../../theme/formSx';

type Linkable = { id: string; name: string; reference: string | null };
export type DeadlineLinks = { serverIds: string[]; applicationIds: string[] };

const labelSx = { display: 'flex', alignItems: 'center', gap: '8px', fontSize: 13, cursor: 'pointer', minWidth: 0 } as const;
const boxSx = { p: 0, '& .MuiSvgIcon-root': { fontSize: 18 } } as const;

/** A list to tick, its title ticking or clearing it whole. What is `linked` already stays ticked: its links are removed on the record. */
function LinkList({ title, records, linked, ticked, onChange, withReference = false }: {
  title: string;
  records: Linkable[];
  linked: ReadonlySet<string>;
  ticked: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  withReference?: boolean;
}) {
  const { t } = useTranslation('it');
  const free = records.filter((record) => !linked.has(record.id));
  const count = records.filter((record) => linked.has(record.id) || ticked.has(record.id)).length;
  const toggle = (id: string) => {
    const next = new Set(ticked);
    if (!next.delete(id)) next.add(id);
    onChange(next);
  };
  return (
    <Box role="group" aria-label={title} sx={{ minWidth: 0 }}>
      <Box component="label" sx={{ ...labelSx, mb: '4px', fontSize: 12, fontWeight: 500, color: 'kanap.text.secondary' }}>
        <Checkbox
          sx={boxSx}
          checked={count === records.length}
          indeterminate={count > 0 && count < records.length}
          disabled={free.length === 0}
          inputProps={{ 'aria-label': title }}
          onChange={() => onChange(new Set(count === records.length ? [] : free.map((record) => record.id)))}
        />
        {title}
        <Box component="span" sx={{ ml: 'auto', fontWeight: 400, color: 'kanap.text.tertiary', fontVariantNumeric: 'tabular-nums' }}>
          {t('pages.endOfSupport.dialog.ticked', { ticked: count, total: records.length })}
        </Box>
      </Box>
      <Box sx={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px', p: '8px 10px', border: '1px solid', borderColor: 'kanap.border.soft', borderRadius: '6px' }}>
        {records.map((record) => (
          <Box component="label" key={record.id} sx={{ ...labelSx, color: linked.has(record.id) ? 'kanap.text.tertiary' : 'kanap.text.primary' }}>
            <Checkbox sx={boxSx} checked={linked.has(record.id) || ticked.has(record.id)} disabled={linked.has(record.id)} onChange={() => toggle(record.id)} />
            <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              {withReference && record.reference && <><RelationRef>{record.reference}</RelationRef>{' '}</>}{record.name}
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

const NONE: ReadonlySet<string> = new Set();
const idsOf = (records: Linkable[]) => new Set(records.map((record) => record.id));

/**
 * What a record that deals with a deadline is about: its name and its date when it is created
 * (`draft`), and the servers and applications of the deadline it is linked to, all ticked at first.
 */
export default function DeadlineRecordDialog({ title, saveLabel, dateLabel, draft, servers, applications, linked, busy, error, onSave, onClose }: {
  title: string;
  saveLabel: string;
  dateLabel?: string;
  draft?: { name: string; date: string };
  servers: Linkable[];
  applications: Linkable[];
  /** Linked already, for a record that exists. */
  linked?: ReadonlySet<string>;
  busy: boolean;
  error: string | null;
  onSave: (record: { name: string; date: string } & DeadlineLinks) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('it');
  const [name, setName] = React.useState(draft?.name ?? '');
  const [date, setDate] = React.useState(draft?.date ?? '');
  const [serverIds, setServerIds] = React.useState(() => idsOf(servers));
  const [applicationIds, setApplicationIds] = React.useState(() => idsOf(applications));
  const kept = linked ?? NONE;
  const chosen = (records: Linkable[], ticked: ReadonlySet<string>) => records.map((record) => record.id).filter((id) => ticked.has(id) && !kept.has(id));
  const links = { serverIds: chosen(servers, serverIds), applicationIds: chosen(applications, applicationIds) };
  const nothing = draft ? !name.trim() : links.serverIds.length + links.applicationIds.length === 0;
  return (
    <KanapDialog
      open
      title={title}
      saveLabel={saveLabel}
      saveDisabled={nothing}
      saveLoading={busy}
      closeDisabled={busy}
      notice={error && <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger' }}>{error}</Typography>}
      onSave={() => onSave({ name: name.trim(), date, ...links })}
      onClose={() => { if (!busy) onClose(); }}
      sx={{ maxWidth: 640 }}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {draft && (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 180px' }, gap: 2 }}>
            <PropertyRow label={t('pages.endOfSupport.dialog.name')} required>
              <TextField value={name} onChange={(event) => setName(event.target.value)} fullWidth variant="standard" sx={drawerFieldValueSx} />
            </PropertyRow>
            <PropertyRow label={dateLabel}>
              <DateEUField label={dateLabel ?? ''} valueYmd={date} onChangeYmd={setDate} hideLabel textFieldSx={drawerFieldValueSx} />
            </PropertyRow>
          </Box>
        )}
        {(servers.length > 0 || applications.length > 0) && (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: servers.length > 0 && applications.length > 0 ? '1fr 1fr' : '1fr' }, gap: 2 }}>
            {servers.length > 0 && <LinkList title={t('pages.endOfSupport.detail.servers')} records={servers} linked={kept} ticked={serverIds} onChange={setServerIds} />}
            {applications.length > 0 && <LinkList title={t('pages.endOfSupport.detail.applications')} records={applications} linked={kept} ticked={applicationIds} onChange={setApplicationIds} withReference />}
          </Box>
        )}
      </Box>
    </KanapDialog>
  );
}
