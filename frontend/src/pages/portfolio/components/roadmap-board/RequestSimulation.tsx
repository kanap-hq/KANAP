import React from 'react';
import { Box, Button } from '@mui/material';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import RequestEffort from './RequestEffort';
import RelationAddPicker from '../../../../components/workspace/RelationAddPicker';
import { formatItemRef } from '../../../../utils/item-ref';
import type { Exploration, RoadmapResponse } from './types';
import { useRequestSearchKey } from './useRoadmap';

const K = 'planning.board.request';

async function availableRequests(q: string, signal?: AbortSignal) {
  const filters = { status: { filterType: 'set', values: ['pending_review', 'candidate', 'approved', 'on_hold'] } };
  const { data } = await api.get<{ items: { id: string; item_number: number; name: string }[] }>('/portfolio/requests', {
    params: { q, sort: 'priority_score:DESC', limit: 30, filters: JSON.stringify(filters) }, signal,
  });
  return data.items.map((row) => ({ id: row.id, ref: formatItemRef('request', row.item_number), label: row.name }));
}

type Change = (request: Exploration['request']) => void;

export default function RequestSimulation({ roadmap, change, disabled, current, asked, dismiss, onLostAccess }: {
  roadmap: RoadmapResponse; change: Change; disabled: boolean; current?: Exploration['request'];
  asked: string | null; dismiss: () => void; onLostAccess: () => void;
}) {
  const { t } = useTranslation('portfolio');
  const searchKey = useRequestSearchKey();
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const [selected, setSelected] = React.useState<string>();
  const request = roadmap.simulatedRequest;
  const ref = selected ?? (asked && /^REQ-[1-9]\d{0,9}$/.test(asked) ? asked : undefined);
  const close = () => { setSelected(undefined); dismiss(); };
  const excluded = request && roadmap.missing.excluded.find((e) => e.project.key === request.ref);
  return (
    <>
      {ref && <RequestEffort key={searchKey + ref} requestRef={ref} roadmap={roadmap}
        current={current?.ref === ref ? current : undefined} disabled={disabled}
        onLostAccess={onLostAccess} close={close} apply={(next) => { close(); change(next); }} />}
      {!request ? (
        <>
          <Button variant="action" disabled={disabled} onClick={(e) => setAnchor(e.currentTarget)}>{t(K + '.add')}</Button>
          {anchor && <RelationAddPicker anchorEl={anchor} searchKey={searchKey} search={availableRequests}
            excludeIds={new Set()} placeholder={t(K + '.search')} ariaLabel={t(K + '.add')}
            onClose={() => setAnchor(null)} onPick={({ ref }) => {
              setAnchor(null);
              if (ref) setSelected(ref);
            }} />}
        </>
      ) : (
        <>
          <Box sx={{ fontSize: 13 }}>
            {request.ref} {request.name}
            {excluded && <Box component="span" role="status" sx={{ color: 'kanap.text.secondary' }}>
              {' · '}{t(request.unreadable.length ? K + '.unreadable' : 'planning.board.arrival.reasons.' + excluded.code)}
            </Box>}
          </Box>
          <Button variant="action" disabled={disabled} onClick={() => setSelected(request.ref)}>{t(K + '.edit')}</Button>
          <Button variant="action" disabled={disabled} onClick={() => change(undefined)}>{t(K + '.remove')}</Button>
        </>
      )}
    </>
  );
}
