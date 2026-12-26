import React from 'react';
import { Link } from '@mui/material';
import type { TFunction } from 'i18next';
import { Link as RouterLink } from 'react-router-dom';
import type { NetboxAssetRef, NetboxDecision, NetboxNotice, NetboxPlanRow, NetboxRecordRow } from '../../../api/endpoints/netbox';
import { catalogDiffLabel } from '../../../utils/catalogDiffLabel';
import type { ReviewAction, ReviewRow } from '../inventory/ReviewTable';
import { DECISION_NOTICE_CODES, DIFF_FIELD_KEYS } from './netboxText';

const N = 'pages.netbox.';

export type NetboxWords = { t: TFunction; notice: (notice: NetboxNotice | null | undefined, options?: { preview?: boolean }) => string };

const nameOf = (t: TFunction, row: { external_name: string | null }) => row.external_name || t(`${N}records.unnamed`);
const typeOf = (t: TFunction, row: { external_type: string }) => t(`${N}objectType.${row.external_type}`);

export function AssetName({ asset }: { asset: NetboxAssetRef }) {
  return (
    <>
      <Link component={RouterLink} to={`/it/assets/${asset.asset_reference || asset.id}`} underline="hover" color="inherit">{asset.name}</Link>
      {asset.asset_reference && <div className="quiet">{asset.asset_reference}</div>}
    </>
  );
}

/** "Serial number: OLD1 → NEW1", in the words of the screen. */
function Diffs({ row, t }: { row: NetboxPlanRow; t: TFunction }) {
  const value = (field: string, raw: string | null) => catalogDiffLabel(field, raw, t) || t(`${N}preview.empty`);
  return (
    <>
      {row.diffs.map(({ field, before, after }) => (
        <div key={field}>
          {`${DIFF_FIELD_KEYS.includes(field) ? t(`${N}diffFields.${field}`) : field}: ${value(field, before)} → ${value(field, after)}`}
        </div>
      ))}
    </>
  );
}

/** An object of the plan. `decision`: what the person decided, held until Apply. */
export function planRow(row: NetboxPlanRow, key: string, { t, notice }: NetboxWords, decision: NetboxDecision | null, label: NetboxAssetRef | undefined): ReviewRow {
  const asked = row.action === 'ambiguous';
  const guessed = row.matched_by === 'serial' || row.matched_by === 'fqdn' || row.matched_by === 'name';
  const asset = decision?.action === 'link' ? label ?? row.asset : decision ? null : row.asset;
  const creates = decision ? decision.action === 'create' : row.action === 'create';
  let actions: ReviewAction[];
  if (decision) actions = ['take_back', 'choose', 'set_aside'];
  // An object an earlier run linked is settled: only its changes show.
  else if (row.matched_by === 'link') actions = [];
  else actions = asked && row.candidates.length === 1 ? ['accept', 'choose', 'set_aside'] : ['choose', 'set_aside'];
  if (decision?.action === 'ignore') actions = ['take_back'];
  return {
    key,
    name: nameOf(t, row),
    href: row.external_url,
    source: <div className="quiet">{typeOf(t, row)}</div>,
    proposal: asset ? <AssetName asset={asset} />
      : creates ? t(`${N}review.newAsset`)
        : asked && !decision ? row.candidates.map((candidate) => <div key={candidate.id}><AssetName asset={candidate} /></div>) : null,
    reason: (
      <>
        {decision?.action === 'create' && <div>{t(`${N}preview.decided.created`)}</div>}
        {decision?.action === 'ignore' && <div>{t(`${N}preview.decided.ignored`)}</div>}
        {decision?.action === 'link' && <div>{t(`${N}preview.decided.linked`, { name: asset?.name ?? '' })}</div>}
        {!decision && guessed && <div>{t(`${N}preview.matchedBy.${row.matched_by}`)}</div>}
        {!decision && asked && row.warnings.filter(({ code }) => DECISION_NOTICE_CODES.includes(code)).map((warning) => (
          <div key={warning.code}>{notice(warning, { preview: true })}</div>
        ))}
        {!asked && decision?.action !== 'ignore' && <Diffs row={row} t={t} />}
        {row.action === 'unchanged' && decision?.action !== 'ignore' && <div>{t(`${N}preview.alreadyIdentical`)}</div>}
      </>
    ),
    actions,
  };
}

/** A record of an earlier synchronisation: missing, in error, ignored, or waiting for an answer. */
export function recordRow(row: NetboxRecordRow, key: string, { t, notice }: NetboxWords, actions: ReviewAction[], { after, plan }: { after?: string; plan?: NetboxPlanRow } = {}): ReviewRow {
  const asset = row.asset ?? plan?.asset;
  return {
    key,
    name: nameOf(t, row),
    href: row.external_url,
    source: <div className="quiet">{row.asset?.kind_label || typeOf(t, row)}</div>,
    proposal: asset ? <AssetName asset={asset} /> : plan?.action === 'create' ? t(`${N}review.newAsset`) : row.candidates.map((candidate) => <div key={candidate.id}><AssetName asset={candidate} /></div>),
    reason: <>{notice(row.message)}{after && <div className="quiet">{after}</div>}</>,
    actions,
  };
}
