import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { ICellRendererParams } from 'ag-grid-community';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import CheckboxSetFilter from '../../components/CheckboxSetFilter';
import CheckboxSetFloatingFilter from '../../components/CheckboxSetFloatingFilter';
import DeleteSelectedButton, { type DeleteCheck } from '../../components/DeleteSelectedButton';
import PageHeader from '../../components/PageHeader';
import ServerDataGrid, { type EnhancedColDef, type ListRequest } from '../../components/ServerDataGrid';
import ExportFormatButton from '../../components/csv/ExportFormatButton';
import type { ExportFormat } from '../../components/csv/exportFormat';
import { downloadServerExport } from '../../components/csv/serverExport';
import { LinkCellRenderer } from '../../components/grid/renderers';
import ChangeTypeButton from '../../components/software/ChangeTypeButton';
import TextTooltip from '../../components/workspace/TextTooltip';
import { useFeatures } from '../../config/FeaturesContext';
import { MONO_FONT_FAMILY } from '../../config/ThemeContext';
import { useUrlFilterModel } from '../../hooks/useListContextSearch';
import { useLocale } from '../../i18n/useLocale';
import { setListFiltersParam } from '../../lib/listContext';
import { refusalCounts } from '../../utils/deleteRefusal';
import { softwarePath } from '../../utils/softwareKind';
import ForbiddenPage from '../ForbiddenPage';
import { EditorVulnerabilitiesCell, VulnerabilitiesCell } from './TechnologiesPage';

export type UtilityRow = {
  id: string;
  reference: string;
  name: string;
  editor: string | null;
  versions: Array<{ id: string; label: string; servers: number }>;
  servers: number;
  /** CVE still to review, and those critical or high (null while the vulnerability feed is off). */
  vulnerabilities_to_review?: number | null;
  vulnerabilities_severe?: number | null;
  vulnerability_alerts?: boolean;
};

/**
 * The utilities (browsers, agents, small tools): counted and followed for their vulnerabilities, without
 * the governance of a technology. The list has no lifecycle, criticality nor owner on purpose.
 */
export default function UtilitiesPage() {
  const { t, i18n } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const navigate = useNavigate();
  const location = useLocation();
  const { hasLevel } = useAuth();
  const { config } = useFeatures();
  const vulnerabilityFeed = config.features.vulnerabilityFeed === true;
  const gridApiRef = useRef<any>(null);
  const [selectedRows, setSelectedRows] = useState<UtilityRow[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [exportFailed, setExportFailed] = useState(false);
  const urlFilterState = useUrlFilterModel(location.search, '/utilities');
  const lastQueryRef = useRef<{ sort: string; q: string; filters: Record<string, unknown> } | null>(null);
  const requestRef = useRef<ListRequest | null>(null);
  const canCreate = hasLevel('infrastructure', 'member');
  const canAdmin = hasLevel('infrastructure', 'admin');

  const buildWorkspaceSearch = useCallback(() => {
    const sp = new URLSearchParams();
    sp.set('sort', lastQueryRef.current?.sort || 'name:ASC');
    if (lastQueryRef.current?.q) sp.set('q', lastQueryRef.current.q);
    setListFiltersParam(sp, '/utilities', lastQueryRef.current?.filters || {});
    return sp;
  }, []);

  const LinkCell = useMemo(() => {
    const Cell: React.FC<ICellRendererParams<UtilityRow, any>> = (params) => (
      <LinkCellRenderer
        {...params}
        linkType="internal"
        getHref={(row: UtilityRow) => (row?.id ? `${softwarePath('utility', row.reference || row.id)}?${buildWorkspaceSearch().toString()}` : undefined)}
        onNavigate={(href) => navigate(href)}
      />
    );
    return Cell;
  }, [buildWorkspaceSearch, navigate]);

  // One version shows its label, several their number, with each one and its servers on hover.
  const VersionsCell = useMemo(() => {
    const Cell: React.FC<ICellRendererParams<UtilityRow, any>> = ({ data }) => {
      const versions = data?.versions ?? [];
      if (versions.length === 0) return <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>—</Box>;
      if (versions.length === 1) return <span>{versions[0].label}</span>;
      return (
        <TextTooltip title={versions.map((version) => `${version.label} · ${t('workspace.technology.versions.servers', { count: version.servers })}`).join('\n')}>
          <span>{t('utilities.versionCount', { count: versions.length })}</span>
        </TextTooltip>
      );
    };
    return Cell;
  }, [t]);

  const editorValues = useCallback(async () => {
    const res = await api.get<{ editor?: Array<string | null> }>('/utilities/filter-values', { params: { fields: 'editor' } });
    return (res.data?.editor || []).map((editor) => ({ value: editor, label: editor ?? t('common:filters.blank') }));
  }, [t]);

  const columns: EnhancedColDef<UtilityRow>[] = useMemo(() => [
    {
      headerName: t('pages.technologies.columns.reference'),
      field: 'reference',
      width: 110,
      cellRenderer: LinkCell,
      cellStyle: { fontFamily: MONO_FONT_FAMILY, fontSize: '12px' },
    },
    { headerName: t('common.name'), field: 'name', minWidth: 200, flex: 1, cellRenderer: LinkCell },
    {
      headerName: t('pages.technologies.columns.editor'),
      field: 'editor',
      width: 180,
      cellRendererParams: { tooltip: (row: UtilityRow) => row.editor ?? '' },
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: editorValues },
      cellRenderer: vulnerabilityFeed ? EditorVulnerabilitiesCell : LinkCell,
    },
    { headerName: t('utilities.columns.versions'), field: 'versions', width: 150, sortable: false, filter: false, cellRenderer: VersionsCell },
    { headerName: t('pages.technologies.columns.servers'), field: 'servers', width: 100, type: 'rightAligned', sortable: false, filter: false, cellRenderer: LinkCell },
    ...(vulnerabilityFeed
      ? [{
        headerName: t('pages.technologies.columns.vulnerabilitiesShort'),
        field: 'vulnerabilities_to_review' as const,
        width: 150,
        headerTooltip: t('pages.technologies.columns.vulnerabilities'),
        sortable: false,
        filter: false,
        cellRenderer: VulnerabilitiesCell,
      }]
      : []),
  ], [LinkCell, VersionsCell, editorValues, t, vulnerabilityFeed]);

  if (!hasLevel('infrastructure', 'reader')) {
    return <ForbiddenPage resource="infrastructure" level="reader" />;
  }

  const openCreate = () => navigate(`/it/utilities/new?${buildWorkspaceSearch().toString()}`);

  // The utilities the list shows: its search, filters and sort.
  const exportFile = async (format: ExportFormat) => {
    setExportFailed(false);
    const { sort, q, filters } = (requestRef.current?.params ?? {}) as Record<string, string | undefined>;
    try {
      await downloadServerExport({
        url: '/utilities/export', format, language: i18n.resolvedLanguage, fileBase: 'utilities', params: { sort, q, filters },
      });
    } catch {
      setExportFailed(true);
    }
  };

  const actions = (
    <Stack direction="row" spacing={1}>
      {canCreate && <Button variant="action-primary" onClick={openCreate}>{t('utilities.new')}</Button>}
      <ExportFormatButton label={t('common:export.button')} onExport={exportFile} />
      <ChangeTypeButton
        list
        items={selectedRows.map(({ id, reference, name }) => ({ kind: 'utility', id, reference, name }))}
        onChanged={() => {
          gridApiRef.current?.deselectAll();
          setRefreshKey((k) => k + 1);
        }}
        onUndone={() => setRefreshKey((k) => k + 1)}
      />
      {canAdmin && (
        <DeleteSelectedButton
          selectedRows={selectedRows}
          endpoint="/utilities/bulk"
          getItemId={(row) => row.id}
          getItemName={(row) => row.name}
          checkDelete={async (ids) => {
            const res = await api.post<{ refused?: DeleteCheck['refused']; removes?: Array<{ type: string; total: number }> }>('/utilities/delete-check', { ids });
            const removes = res.data?.removes || [];
            const refused = Array.isArray(res.data?.refused) ? res.data.refused : [];
            const count = ids.length - refused.length;
            return {
              refused,
              warning: removes.length > 0
                ? t('utilities.delete.warningCounted', { count, usages: refusalCounts({ usages: removes }, t, locale) })
                : t('utilities.delete.warning', { count }),
            };
          }}
          warning={t('utilities.delete.warning', { count: selectedRows.length })}
          itemLabels={{
            toDelete: (count) => t('utilities.delete.toDelete', { count }),
            deleted: (count) => t('utilities.delete.deleted', { count }),
            title: (count) => t('utilities.delete.title', { count }),
          }}
          gridApi={gridApiRef.current}
          onDeleteSuccess={() => { setRefreshKey((k) => k + 1); }}
        />
      )}
    </Stack>
  );

  return (
    <>
      <PageHeader title={t('utilities.title')} actions={actions} />
      {exportFailed && (
        <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.text.secondary', mb: 1 }}>{t('pages.vulnerabilities.exportFailed')}</Typography>
      )}
      {urlFilterState.ready && (
        <ServerDataGrid<UtilityRow>
          columns={columns}
          endpoint="/utilities"
          queryKey="utilities"
          showRowCount
          defaultSort={{ field: 'name', direction: 'ASC' }}
          initialState={urlFilterState.model ? { filter: { filterModel: urlFilterState.model } } : undefined}
          requiredColumns={['name']}
          enableColumnChooser
          columnPreferencesKey="it-utilities"
          refreshKey={refreshKey}
          enableSearch
          enableRowSelection={canCreate}
          onSelectionChanged={setSelectedRows}
          onGridApiReady={(gridApi) => { gridApiRef.current = gridApi; }}
          onListRequestChange={(request) => { requestRef.current = request; }}
          emptyState={(
            <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="center" data-testid="utilities-empty">
              <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('utilities.empty')}</Typography>
              {canCreate && <Button variant="contained" size="small" onClick={openCreate}>{t('utilities.new')}</Button>}
            </Stack>
          )}
          onQueryStateChange={(state) => {
            lastQueryRef.current = { sort: state.sort, q: state.q || '', filters: state.filterModel || {} };
          }}
        />
      )}
    </>
  );
}
