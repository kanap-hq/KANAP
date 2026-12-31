import React from 'react';
import { Alert, Box, Link, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InventoryApplication, InventoryReadCounts, InventoryRefused } from '../../../api/endpoints/inventory';
import { formatCount } from '../../../i18n/formatters';
import { useLocale } from '../../../i18n/useLocale';
import { environmentLabel } from '../../../utils/applicationEnvironments';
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

/** How many things were written on the records, or are asked again. */
function writesOf(plan: InventoryApplication): number {
  return (plan.locations?.created ?? 0) + plan.servers.created + plan.servers.linked + plan.servers.asked + plan.technologies.created + (plan.utilities?.created ?? 0) + plan.versions.created
    + plan.links.created + plan.links.updated + plan.operating_systems.written + plan.applications.assigned
    + (plan.completed?.servers ?? 0) + (plan.identified?.records ?? 0) + (plan.updated?.servers ?? 0) + (plan.links.removed ?? 0) + (plan.applications.created ?? 0) + (plan.applications.deployments?.created ?? 0) + (plan.retired?.servers ?? 0);
}

/** The rows whose record said no, each with why: the rest was written. */
function Refused({ refused }: { refused: InventoryApplication['refused'] }) {
  const { t } = useTranslation(['it', 'errors']);
  // The refusal in the person's language, when its sentence needs no value the report does not keep.
  const why = ({ code, message }: InventoryRefused) => {
    const sentence = code ? t(`errors:${code}`, { defaultValue: '', skipInterpolation: true }) : '';
    return sentence && !sentence.includes('{{') ? sentence : message;
  };
  const beyond = refused.total - refused.items.length;
  const again = refused.items.some(({ kind }) => kind !== 'operating_system');
  return (
    <Alert severity="warning" sx={{ mt: 1.5 }}>
      <Box sx={{ fontWeight: 500 }}>{t(`${K}apply.refused`, { count: refused.total })}</Box>
      <Box component="ul" sx={{ m: 0, pl: 2, maxHeight: 220, overflowY: 'auto', overflowWrap: 'anywhere' }}>
        {refused.items.map((item) => (
          <li key={`${item.kind}:${item.id}`}>
            {item.kind === 'operating_system' ? t(`${K}apply.refusedSystem`, { name: item.name, message: why(item) }) : `${item.name}: ${why(item)}`}
          </li>
        ))}
        {beyond > 0 && <li>{t(`${K}apply.andMore`, { count: beyond })}</li>}
      </Box>
      {again && t(`${K}apply.refusedAgain`)}
    </Alert>
  );
}

/** What was written on the records. */
export default function ApplicationSummary({ plan }: { plan: InventoryApplication }) {
  const { t } = useTranslation('it');
  const servers = (action: 'create' | 'link') => plan.servers.items.filter((item) => item.action === action).map((item) => (
    item.same_as ? t(`${K}apply.sameAs`, { name: item.name, other: item.same_as.name }) : item.asset?.name ?? item.name
  ));
  const placeOf = ({ environment, deployment_name }: { environment?: string; deployment_name?: string | null }) => [environment && environmentLabel(t, environment), deployment_name].filter(Boolean).join(' · ');
  const links = (action: 'create' | 'update' | 'remove') => plan.links.items?.filter((item) => item.action === action).map(({ technology, version, server }) => `${[technology, version].filter(Boolean).join(' ')} (${server})`);
  const records = (changed: InventoryApplication['updated']) => changed?.items.map(({ name, asset, fields }) => `${asset?.name ?? name} (${fields.map((field) => t(`${K}fields.${field}`)).join(', ')})`);
  const lines: Line[] = [
    { key: 'apply.locations', count: plan.locations?.created ?? 0, names: plan.locations?.items.map(({ name }) => name) },
    { key: 'apply.serversCreated', count: plan.servers.created, names: servers('create') },
    { key: 'apply.serversLinked', count: plan.servers.linked, names: servers('link') },
    { key: 'apply.technologies', count: plan.technologies.created, names: plan.technologies.items.map(({ target }) => targetName(t, target)) },
    { key: 'apply.utilities', count: plan.utilities?.created ?? 0, names: plan.utilities?.items.map(({ target }) => targetName(t, target)) },
    { key: 'apply.versions', count: plan.versions.created, names: plan.versions.items.map(({ technology, label }) => `${technology} ${label}`) },
    { key: 'apply.linksCreated', count: plan.links.created, names: links('create') },
    { key: 'apply.linksUpdated', count: plan.links.updated, names: links('update') },
    { key: 'apply.linksRemoved', count: plan.links.removed ?? 0, names: links('remove') },
    { key: 'apply.operatingSystems', count: plan.operating_systems.written, names: plan.operating_systems.items?.map(({ system, server }) => `${system} (${server})`) },
    { key: 'apply.completed', count: plan.completed?.servers ?? 0, names: records(plan.completed) },
    { key: 'apply.identified', count: plan.identified?.records ?? 0, names: plan.identified?.items.map(({ name }) => name) },
    { key: 'apply.updated', count: plan.updated?.servers ?? 0, names: records(plan.updated) },
    { key: 'apply.retired', count: plan.retired?.servers ?? 0, names: plan.retired?.items.map(({ name, asset }) => asset?.name ?? name) },
    { key: 'apply.applicationsCreated', count: plan.applications.created ?? 0, names: plan.applications.created_names },
    {
      key: 'apply.deployments', count: plan.applications.deployments?.created ?? 0,
      names: plan.applications.deployments?.items.map((item) => `${targetName(t, item.application)} (${placeOf(item)})`),
    },
    { key: 'apply.applications', count: plan.applications.assigned, names: plan.applications.items.map((item) => `${targetName(t, item.application)} (${[item.server.name, placeOf(item)].filter(Boolean).join(', ')})`) },
    { key: 'apply.asked', count: plan.servers.asked },
    { key: 'apply.withheld', count: plan.applications.withheld },
  ].filter((line) => line.count > 0);
  return (
    <>
      {writesOf(plan) === 0 && <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${K}apply.nothing`)}</Typography>}
      {lines.length > 0 && <Lines lines={lines} />}
      {plan.refused.total > 0 && <Refused refused={plan.refused} />}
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
