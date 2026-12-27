import React from 'react';
import { Box } from '@mui/material';
import type { TFunction } from 'i18next';
import type { InventoryServer, InventorySoftware } from '../../../api/endpoints/inventory';
import TextTooltip from '../../../components/workspace/TextTooltip';
import { formatCount } from '../../../i18n/formatters';
import type { ReviewAction, ReviewRow } from './ReviewTable';
import { isWithheld, K, osText, proposedChoice, publisherName, reasonText, SET_ASIDE, targetKind, targetName, yoursText } from './inventoryText';

export type RowWords = {
  t: TFunction;
  locale: string;
  /** Kad answers on this workspace: a question left to the person says why. */
  kad: boolean;
  /** The label of a type and an environment, for a server to create. */
  kindLabel: (code: string) => string;
  environmentLabel: (code: string) => string;
};

/** "Kad", before his reason: a word, not a badge. */
function KadName({ t }: { t: TFunction }) {
  return <Box component="span" sx={{ fontWeight: 500, color: 'kanap.text.primary' }}>{t(`${K}kad.name`)}</Box>;
}

function Reason({ row, words, settled }: { row: InventorySoftware | InventoryServer; words: RowWords; settled?: boolean }) {
  const { t } = words;
  if (settled) return <><KadName t={t} />{' · '}{t(`${K}kad.settled`)}</>;
  if (row.decided_by === 'kad') return <><KadName t={t} />{' · '}{row.decision_note || reasonText(t, row)}</>;
  const yours = words.kad && row.for_person && row.state === 'to_decide';
  // "Yours to decide: the record is retired." says the reason with it.
  const saidOnce = yours && ['target_deleted', 'asset_deleted', 'record_retired', 'refused'].includes(row.reason);
  return (
    <>
      {saidOnce ? yoursText(t, row.reason) : reasonText(t, row)}
      {row.decision_note && <div className="quiet">{row.decision_note}</div>}
      {yours && !saidOnce && <div className="quiet">{yoursText(t, row.reason)}</div>}
    </>
  );
}

/** What the person may do with a row, by its list. A row a rule settled has no decision to take back. */
function actionsOf(row: InventorySoftware | InventoryServer): ReviewAction[] {
  if (row.state === 'set_aside') return ['take_back'];
  // Recognised, whether Apply writes it now or once its servers are decided.
  if (row.state === 'ready' || row.state === 'applied') return row.decided_by === 'rule' ? ['choose', 'set_aside'] : ['take_back', 'choose', 'set_aside'];
  // A software without a proposal has nothing to accept; a server without one is created.
  return 'versions' in row && !proposedChoice(row) ? ['choose', 'set_aside'] : ['accept', 'choose', 'set_aside'];
}

const none = (t: TFunction) => <span className="quiet">{t(`${K}proposal.none`)}</span>;

export function softwareRow(row: InventorySoftware, key: string, words: RowWords, settled = false): ReviewRow {
  const { t, locale } = words;
  // Accept sets it aside: the first candidate is one of the other proposals.
  const aside = row.suggested === SET_ASIDE;
  const target = row.target ?? (aside ? null : row.candidates[0]) ?? null;
  const others = row.target ? 0 : Math.max(0, row.candidates.length - (aside ? 0 : 1));
  const versions = row.versions.map(({ version }) => version).filter(Boolean).join(', ');
  const more = row.versions_total - row.versions.length;
  const unreadable = row.versions.filter((item) => item.unreadable).map(({ version }) => version).join(', ');
  return {
    key,
    name: row.name,
    settled,
    source: (
      <>
        <div className="mono">
          {versions || t(`${K}versions.unknown`)}
          {more > 0 && ` · ${t(`${K}versions.more`, { count: more })}`}
        </div>
        {unreadable && <div className="quiet">{t(`${K}versions.unreadable`, { versions: unreadable })}</div>}
        {publisherName(row.publisher) && <div className="quiet">{publisherName(row.publisher)}</div>}
      </>
    ),
    proposal: row.state === 'set_aside' ? null : (
      <>
        {target ? <div>{targetName(t, target)}</div> : aside ? <div>{t(`${K}proposal.setAside`)}</div> : none(t)}
        {target && !isWithheld(target) && <div className="quiet">{targetKind(t, target)}</div>}
        {!!row.fills?.total && (
          <div>
            {t(`${K}proposal.number`, { numbers: row.fills.items.map(({ number }) => number).join(', ') })}
            {row.fills.total > row.fills.items.length && ` · ${t(`${K}versions.more`, { count: row.fills.total - row.fills.items.length })}`}
          </div>
        )}
        {others > 0 && <div className="quiet">{t(`${K}proposal.others`, { count: others })}</div>}
        {!row.target && row.candidates_withheld > 0 && (
          <div className="quiet">{t(`${K}proposal.withheldCount`, { count: row.candidates_withheld })}</div>
        )}
      </>
    ),
    reason: (
      <>
        <Reason row={row} words={words} settled={settled} />
        {row.state === 'applied' && row.servers_to_decide > 0 && <div className="quiet">{t(`${K}waiting.servers`, { count: row.servers_to_decide })}</div>}
      </>
    ),
    servers: formatCount(row.servers, locale),
    vulnerabilities: row.state === 'set_aside' ? null : <Vulnerabilities row={row} t={t} locale={locale} />,
    actions: settled ? [] : actionsOf(row),
  };
}

/** What Apply writes of an operating system: its exact number alone, or the whole. */
function systemText(t: TFunction, { from, to, number }: { from: string | null; to: string; number?: string }): string {
  if (number) return t(`${K}proposal.systemNumber`, { from, numbers: number });
  return t(`${K}proposal.${from ? 'systemChange' : 'systemNew'}`, { from, to });
}

/** The CVE published for the product. "Not counted" is never "none". */
function Vulnerabilities({ row, t, locale }: { row: InventorySoftware; t: TFunction; locale: string }) {
  if (row.known_cves == null) {
    return <TextTooltip title={t(`${K}cves.notCountedHint`)} sx={{ color: 'kanap.text.tertiary', fontSize: 12 }}>{t(`${K}cves.notCounted`)}</TextTooltip>;
  }
  if (row.known_cves === 0) return <span className="quiet">{t(`${K}cves.none`)}</span>;
  return (
    <>
      <TextTooltip title={t(`${K}cves.hint`)}>{formatCount(row.known_cves, locale)}</TextTooltip>
      {(row.known_exploited ?? 0) > 0 && (
        <Box sx={{ fontSize: 12, color: 'kanap.danger' }}>{t(`${K}cves.exploited`, { count: row.known_exploited ?? 0 })}</Box>
      )}
      {row.to_confirm && (
        <div>
          <TextTooltip title={t(`${K}cves.toConfirmHint`)} sx={{ color: 'kanap.text.secondary', fontSize: 12 }}>{t(`${K}cves.toConfirm`)}</TextTooltip>
        </div>
      )}
    </>
  );
}

export function serverRow(row: InventoryServer, key: string, words: RowWords, settled = false): ReviewRow {
  const { t } = words;
  const creates = row.proposal?.action === 'create' ? row.proposal.asset ?? null : null;
  const asset = row.asset ?? (row.state === 'to_decide' ? row.candidates[0] ?? null : null);
  const others = row.state === 'to_decide' ? Math.max(0, row.candidates.length - 1) : 0;
  const isNew = row.proposal?.action === 'create' || (row.state === 'to_decide' && createsOnAccept(row));
  return {
    key,
    name: row.name,
    settled,
    source: osText(row.os) ? <div className="quiet">{osText(row.os)}</div> : null,
    proposal: row.state === 'set_aside' ? null : (
      <>
        {asset ? <div>{asset.name}</div> : isNew ? <div>{row.name}</div> : none(t)}
        {asset && <div className="quiet">{[asset.reference, t(`${K}proposal.existingServer`)].filter(Boolean).join(' · ')}</div>}
        {isNew && !asset && (
          <div className="quiet">
            {[t(`${K}proposal.newServer`), creates && words.kindLabel(creates.kind), creates && words.environmentLabel(creates.environment)].filter(Boolean).join(' · ')}
          </div>
        )}
        {others > 0 && <div className="quiet">{t(`${K}proposal.others`, { count: others })}</div>}
        {row.updates?.operating_system && <div>{systemText(t, row.updates.operating_system)}</div>}
        {!!row.updates?.fields?.length && <div>{t(`${K}proposal.completes`, { fields: row.updates.fields.map(({ field, to }) => `${t(`${K}fields.${field}`)} ${to}`).join(', ') })}</div>}
      </>
    ),
    reason: (
      <>
        <Reason row={row} words={words} settled={settled} />
        {(row.netbox === 'unknown' || row.netbox === 'missing') && <div className="quiet">{t(`${K}netbox.${row.netbox}`)}</div>}
      </>
    ),
    actions: settled ? [] : actionsOf(row),
  };
}

/** Accept creates the server when nothing in Kadratis looks like it. */
export const createsOnAccept = (row: InventoryServer) => row.candidates.length === 0;
