import { Button, Tab as MuiTab, Tabs } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { inventoryApi } from '../../api/endpoints/inventory';
import { useAuth } from '../../auth/AuthContext';
import PageHeader from '../../components/PageHeader';
import { useRecordTabMemory } from '../../hooks/useRecordTab';
import { viewTabsSx } from '../../theme/formSx';
import ForbiddenPage from '../ForbiddenPage';
import { useGlpiInventory } from './inventory/GlpiSource';
import { Empty } from './inventory/importParts';
import InventoryReview from './inventory/InventoryReview';
import { K } from './inventory/inventoryText';
import { INVENTORY_KEY } from './inventory/useInventoryDecisions';
import NetboxReview from './netbox/NetboxReview';
import { useNetboxStatus } from './netbox/useNetboxStatus';

/**
 * Inventory import: what a file, GLPI or Netbox saw on the servers, on one screen, the same for each. Kadratis
 * asks what it does not know and shows what will change; the records change with one button only.
 */
export default function InventoryPage() {
  const { hasLevel } = useAuth();
  // As its route (`ProtectedRoute`).
  return hasLevel('infrastructure', 'admin') ? <Sources /> : <ForbiddenPage resource="infrastructure" level="admin" />;
}

/** The source reviewed: what the files and the connectors saw, or the objects of a connected Netbox. */
function Sources() {
  const { t } = useTranslation('it');
  const [searchParams, setSearchParams] = useSearchParams();
  const { recall, remember } = useRecordTabMemory('inventory-import');
  const named = searchParams.get('source');
  const last = named ? null : recall();
  const netbox = useNetboxStatus();
  const glpi = useGlpiInventory();
  const summaryQuery = useQuery({ queryKey: [...INVENTORY_KEY, 'summary'], queryFn: () => inventoryApi.summary(), enabled: named !== 'netbox' });
  const summary = summaryQuery.data;
  const status = netbox.data;
  const holds = (source: string) => !!summary?.sources.some((read) => read.source === source);
  const hasGlpi = !!glpi.data && (glpi.data.connected || holds('glpi'));
  // The last source chosen here, as long as it is still offered.
  const kept = last === 'files' || (last === 'glpi' && hasGlpi) || (last === 'netbox' && !!status?.configured) ? last : null;
  const asked = named ?? kept;
  // A workspace that only has GLPI, or only has Netbox, opens on it.
  const onGlpi = hasGlpi && (asked === 'glpi' || (!asked && !holds('file') && (glpi.data!.enabled || holds('glpi'))));
  const onNetbox = !onGlpi && (asked === 'netbox' || (!asked && !!status?.configured && summary?.sources.length === 0));
  // Once: a later reading of a failed summary keeps the review in place.
  const awaited = (last === 'netbox' ? [glpi, summaryQuery, netbox] : [glpi, summaryQuery]).some((query) => !query.isFetched && query.failureCount === 0);
  // The address then names it: reload, Back and the help find the same source.
  useEffect(() => {
    if (kept) setSearchParams((params) => { const next = new URLSearchParams(params); next.set('source', kept); return next; }, { replace: true });
  }, [kept, setSearchParams]);
  if (awaited && asked !== 'netbox') return null;

  if (onNetbox && !status?.configured) {
    if (netbox.isPending) return null;
    return (
      <>
        <PageHeader title={t(`${K}title`)} />
        <Empty action={<Button variant="action" component={RouterLink} to="/admin/integrations">{t('pages.netbox.actions.openSettings')}</Button>}>
          {t(netbox.isError ? `${K}loadFailed` : 'pages.netbox.notConfigured')}
        </Empty>
      </>
    );
  }
  const views = [
    { value: 'files', label: t(`${K}sources.file`) },
    ...(hasGlpi ? [{ value: 'glpi', label: t(`${K}sources.glpi`) }] : []),
    ...(status?.configured ? [{ value: 'netbox', label: t(`${K}sources.netbox`) }] : []),
  ];
  const choice = views.length > 1 ? (
    <Tabs
      value={onNetbox ? 'netbox' : onGlpi ? 'glpi' : 'files'}
      onChange={(_event, next: string) => { remember(next); setSearchParams({ source: next }, { replace: true }); }}
      aria-label={t('pages.netbox.review.sources')}
      sx={{ ...viewTabsSx, width: 'fit-content', mt: -1, mb: 2.5 }}
    >
      {views.map(({ value, label }) => <MuiTab key={value} value={value} label={label} />)}
    </Tabs>
  ) : null;
  if (onNetbox && status) return <NetboxReview initial={status} sources={choice} />;
  const source = onGlpi ? 'glpi' : 'file';
  return <InventoryReview key={source} source={source} sources={choice} glpi={onGlpi ? glpi.data : undefined} />;
}
