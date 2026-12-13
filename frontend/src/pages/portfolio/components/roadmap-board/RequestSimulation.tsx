import React from 'react';
import { Box, Button, Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import KanapDialog from '../../../../components/design/KanapDialog';
import { PropertyRow } from '../../../../components/design';
import FormattedNumberField from '../../../../components/inputs/FormattedNumberField';
import RelationAddPicker from '../../../../components/workspace/RelationAddPicker';
import { formatItemRef } from '../../../../utils/item-ref';
import type { Exploration, RoadmapResponse } from './types';
import { useRoadmapScope } from './useRoadmap';

const K = 'planning.board.request';

async function availableRequests(q: string, signal?: AbortSignal) {
  const filters = { status: { filterType: 'set', values: ['pending_review', 'candidate', 'approved', 'on_hold'] } };
  const { data } = await api.get<{ items: { id: string; item_number: number; name: string }[] }>('/portfolio/requests', {
    params: { q, sort: 'priority_score:DESC', limit: 30, filters: JSON.stringify(filters) }, signal,
  });
  return data.items.map((row) => ({ id: row.id, ref: formatItemRef('request', row.item_number), label: row.name }));
}

type Request = NonNullable<RoadmapResponse['simulatedRequest']>;
type Change = (request: Exploration['request']) => void;

function RequestEffort({ request, change, close }: { request: Request; change: Change; close: () => void }) {
  const { t } = useTranslation('portfolio');
  const [values, setValues] = React.useState({ effortIt: request.effortIt, effortBusiness: request.effortBusiness });
  const invalid = (value: number | null) => value != null && (value < 0 || value > 99999999.99);
  const fields = ['effortIt', 'effortBusiness'] as const;
  const ready = fields.some((key) => (values[key] ?? 0) > 0) && fields.every((key) =>
    !invalid(values[key]) && (values[key] != null || !request.unreadable.includes(key === 'effortIt' ? 'it' : 'business')));
  return (
    <KanapDialog open title={t(K + '.edit')} subtitle={request.ref + ' ' + request.name} onClose={close}
      saveDisabled={!ready} saveLabel={t(K + '.apply')} onSave={() => {
        if (!ready) return;
        change({ ref: request.ref, effortIt: values.effortIt ?? 0, effortBusiness: values.effortBusiness ?? 0 });
        close();
      }}>
      <Stack direction="row" spacing={2}>
        {fields.map((key) => {
          const label = t('dialogs.convertToProject.fields.' + key);
          const unreadable = request.unreadable.includes(key === 'effortIt' ? 'it' : 'business');
          return (
            <PropertyRow key={key} label={label}>
              <FormattedNumberField variant="standard" value={values[key] ?? ''} decimals={2} placeholder="0"
                inputProps={{ 'aria-label': label }} error={invalid(values[key]) || (unreadable && values[key] == null)}
                helperText={unreadable && values[key] == null ? t(K + '.band') : undefined}
                onChange={(e) => setValues({ ...values, [key]: e.target.value === '' ? null : Number(e.target.value) })} />
            </PropertyRow>
          );
        })}
      </Stack>
    </KanapDialog>
  );
}

export default function RequestSimulation({ roadmap, change, disabled }: {
  roadmap: RoadmapResponse; change: Change; disabled: boolean;
}) {
  const { t } = useTranslation('portfolio');
  const scope = useRoadmapScope();
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const [edit, setEdit] = React.useState(false);
  const request = roadmap.simulatedRequest;
  if (!request) return (
    <>
      <Button variant="action" disabled={disabled} onClick={(e) => setAnchor(e.currentTarget)}>{t(K + '.add')}</Button>
      {anchor && <RelationAddPicker anchorEl={anchor} searchKey={'roadmap-requests:' + scope} search={availableRequests}
        excludeIds={new Set()} placeholder={t(K + '.search')} ariaLabel={t(K + '.add')}
        onClose={() => setAnchor(null)} onPick={({ ref }) => {
          setAnchor(null);
          if (ref) change({ ref });
        }} />}
    </>
  );
  const excluded = roadmap.missing.excluded.find((e) => e.project.key === request.ref);
  return (
    <>
      <Box sx={{ fontSize: 13 }}>
        {request.ref} {request.name}
        {excluded && <Box component="span" role="status" sx={{ color: 'kanap.text.secondary' }}>
          {' · '}{t(request.unreadable.length ? K + '.unreadable' : 'planning.board.arrival.reasons.' + excluded.code)}
        </Box>}
      </Box>
      <Button variant="action" disabled={disabled} onClick={() => setEdit(true)}>{t(K + '.edit')}</Button>
      <Button variant="action" disabled={disabled} onClick={() => change(undefined)}>{t(K + '.remove')}</Button>
      {edit && <RequestEffort request={request} change={change} close={() => setEdit(false)} />}
    </>
  );
}
