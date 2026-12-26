import React from 'react';
import { Box, Link, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InventoryApplication, InventoryReadCounts } from '../../../api/endpoints/inventory';
import { formatCount } from '../../../i18n/formatters';
import { useLocale } from '../../../i18n/useLocale';
import { K, targetName } from './inventoryText';

const NAMES_SHOWN = 8;

type Line = { key: string; count: number; names?: string[] };

/** A number, what it counts, and the names behind it, the first ones until asked for more. */
function SummaryLine({ line }: { line: Line }) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const [all, setAll] = React.useState(false);
  const names = line.names ?? [];
  const shown = all ? names : names.slice(0, NAMES_SHOWN);
  const folded = names.length - shown.length;
  // The server lists the first hundred.
  const beyond = all || folded === 0 ? Math.max(0, line.count - names.length) : 0;
  return (
    <Box
      component="li"
      sx={{ display: 'grid', gridTemplateColumns: 'minmax(28px, auto) 1fr', columnGap: 1.5, py: 1, borderBottom: '1px solid', borderColor: 'kanap.border.soft', '&:last-of-type': { borderBottom: 0 }, fontSize: 13 }}
    >
      <Box sx={{ fontWeight: 500, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{formatCount(line.count, locale)}</Box>
      <Box sx={{ minWidth: 0 }}>
        {t(`${K}${line.key}`, { count: line.count })}
        {names.length > 0 && (
          <Box sx={{ fontSize: 12, color: 'kanap.text.tertiary', overflowWrap: 'anywhere' }}>
            {shown.join(', ')}
            {folded > 0 && <>{' '}<Link component="button" type="button" onClick={() => setAll(true)} sx={{ fontSize: 12, verticalAlign: 'baseline' }}>{t(`${K}apply.showMore`, { count: folded })}</Link></>}
            {beyond > 0 && ` ${t(`${K}apply.andMore`, { count: beyond })}`}
          </Box>
        )}
      </Box>
    </Box>
  );
}

function Lines({ lines }: { lines: Line[] }) {
  return <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>{lines.map((line) => <SummaryLine key={line.key} line={line} />)}</Box>;
}

/** How many things Apply writes: nothing to write, nothing to apply. */
export function writesOf(plan: InventoryApplication): number {
  return plan.servers.created + plan.servers.linked + plan.technologies.created + plan.versions.created
    + plan.links.created + plan.links.updated + plan.operating_systems.written + plan.applications.assigned;
}

/** What Apply will change, or changed. */
export default function ApplicationSummary({ plan }: { plan: InventoryApplication }) {
  const { t } = useTranslation('it');
  const servers = (action: 'create' | 'link') => plan.servers.items.filter((item) => item.action === action).map((item) => item.asset?.name ?? item.name);
  const lines: Line[] = [
    { key: 'apply.serversCreated', count: plan.servers.created, names: servers('create') },
    { key: 'apply.serversLinked', count: plan.servers.linked, names: servers('link') },
    { key: 'apply.technologies', count: plan.technologies.created, names: plan.technologies.items.map(({ target }) => targetName(t, target)) },
    { key: 'apply.versions', count: plan.versions.created, names: plan.versions.items.map(({ technology, label }) => `${technology} ${label}`) },
    { key: 'apply.linksCreated', count: plan.links.created },
    { key: 'apply.linksUpdated', count: plan.links.updated },
    { key: 'apply.operatingSystems', count: plan.operating_systems.written },
    { key: 'apply.applications', count: plan.applications.assigned, names: plan.applications.items.map(({ application, server }) => `${targetName(t, application)} (${server.name})`) },
  ].filter((line) => line.count > 0);
  return (
    <>
      {lines.length > 0 ? <Lines lines={lines} /> : <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${K}apply.nothing`)}</Typography>}
      {plan.waiting.installations > 0 && (
        <Typography sx={{ mt: 1.5, fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${K}apply.waiting`, { count: plan.waiting.installations })}</Typography>
      )}
    </>
  );
}

/** What a reading found. */
export function ReadingSummary({ counts }: { counts: InventoryReadCounts }) {
  return (
    <Lines
      lines={[
        { key: 'reports.servers', count: counts.servers },
        { key: 'reports.serversAdded', count: counts.servers_added },
        { key: 'reports.serversMissing', count: counts.servers_missing },
        { key: 'reports.software', count: counts.software },
        { key: 'reports.installations', count: counts.installations },
        { key: 'reports.added', count: counts.added },
        { key: 'reports.updated', count: counts.updated },
        { key: 'reports.missing', count: counts.missing },
      ].filter((line, index) => line.count > 0 || index === 0)}
    />
  );
}
