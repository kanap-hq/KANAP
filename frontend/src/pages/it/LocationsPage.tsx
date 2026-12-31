import React, { useCallback, useMemo, useRef } from 'react';
import { Button, Stack, Typography } from '@mui/material';
import { ICellRendererParams } from 'ag-grid-community';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../components/PageHeader';
import ServerDataGrid, { EnhancedColDef } from '../../components/ServerDataGrid';
import CheckboxSetFilter from '../../components/CheckboxSetFilter';
import CheckboxSetFloatingFilter from '../../components/CheckboxSetFloatingFilter';
import { LinkCellRenderer } from '../../components/grid/renderers';
import { useAuth } from '../../auth/AuthContext';
import ForbiddenPage from '../ForbiddenPage';
import { useCountryName } from '../../i18n/countries';
import useItOpsEnumOptions from '../../hooks/useItOpsEnumOptions';

import { useTranslation } from 'react-i18next';
import { useLocale } from '../../i18n/useLocale';
import { formatShortInstantDate } from '../../lib/dateFormat';
import { setListFiltersParam, getWithListContext } from '../../lib/listContext';
import { countValueFormatter } from '../../components/grid/countValueFormatter';
type LocationRow = {
  id: string;
  location_reference: string;
  name: string;
  hosting_type: string;
  provider: string | null;
  operating_company_name?: string | null;
  country_iso: string | null;
  city: string | null;
  servers_count?: number;
  sub_locations?: string[];
  created_at: string;
};

export default function LocationsPage() {
  const { t } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const navigate = useNavigate();
  const { hasLevel } = useAuth();
  const { labelFor, settings, byField } = useItOpsEnumOptions();

  if (!hasLevel('locations', 'reader')) {
    return <ForbiddenPage resource="locations" level="reader" />;
  }
  const hostingTypeCategory = useCallback(
    (code?: string) => {
      if (!code) return 'cloud';
      const opt = settings?.hostingTypes?.find((item) => item.code === code);
      return opt?.category === 'on_prem' ? 'on_prem' : 'cloud';
    },
    [settings?.hostingTypes],
  );

  const countryName = useCountryName();

  // A set filter's values, from the server: the values the column displays, so the
  // country shows its name and the provider its catalog label or operating company.
  const countryLabel = useCallback((code: string) => `${countryName(code)} (${code.toUpperCase()})`, [countryName]);
  const providerLabel = useCallback((value: string) => {
    const known = (byField.serverProvider || []).some((opt) => opt.code === value);
    return known ? labelFor('serverProvider', value) || value : value;
  }, [byField.serverProvider, labelFor]);

  const hostingTypeLabel = useCallback((code?: string | null) => labelFor('hostingType', code) || code || '', [labelFor]);

  const getLocationFilterValues = useCallback((
    field: string,
    opts?: { labelFn?: (value: string) => string },
  ) => {
    const emptyLabel = t('common:filters.blank');
    return async ({ context }: any) => {
      const queryState = context?.getQueryState?.() ?? {};
      const filters = { ...(queryState.filters || {}) };
      delete filters[field];
      const params: Record<string, any> = { fields: field };
      if (queryState.q) params.q = queryState.q;
      if (Object.keys(filters).length > 0) params.filters = JSON.stringify(filters);
      const res = await getWithListContext('/locations/filter-values', params);
      const values = (res.data?.[field] || []) as Array<string | null>;
      const options = values.map((value) => value == null
        ? { value, label: emptyLabel }
        : { value, label: opts?.labelFn ? opts.labelFn(String(value)) : String(value) });
      options.sort((a, b) => (a.label || '').localeCompare(b.label || ''));
      return options;
    };
  }, [t]);

  // The server sorts the country column by its names in this language.
  const gridParams = useMemo(() => ({ lang: locale }), [locale]);

  const lastQueryRef = useRef<{ sort: string; q: string; filters: any } | null>(null);
  const buildWorkspaceSearch = useCallback(() => {
    const sp = new URLSearchParams();
    const state = lastQueryRef.current;
    if (state?.sort) sp.set('sort', state.sort);
    if (state?.q) sp.set('q', state.q);
    setListFiltersParam(sp, '/locations', state?.filters);
    return sp;
  }, []);

  const getLocationHref = useCallback((row: LocationRow) => {
    const sp = buildWorkspaceSearch();
    const qs = sp.toString();
    return `/it/locations/${row.location_reference || row.id}${qs ? `?${qs}` : ''}`;
  }, [buildWorkspaceSearch]);

  const ClickableCell = useMemo(() => {
    const Cell: React.FC<ICellRendererParams<LocationRow, any>> = (params) => (
      <LinkCellRenderer
        {...params}
        linkType="internal"
        getHref={getLocationHref}
        onNavigate={(href) => navigate(href)}
      />
    );
    return Cell;
  }, [getLocationHref, navigate]);

  const columns: EnhancedColDef<LocationRow>[] = [
    {
      headerName: t('pages.locations.columns.reference'),
      field: 'location_reference',
      minWidth: 110,
      filter: 'agTextColumnFilter',
      cellRenderer: ClickableCell,
      cellStyle: {
        fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace",
        fontSize: '12px',
        color: 'var(--kanap-text-secondary)',
        fontVariantNumeric: 'tabular-nums',
      },
    },
    { headerName: t('common.name'), field: 'name', minWidth: 220, filter: 'agTextColumnFilter', cellRenderer: ClickableCell },
    {
      headerName: t('pages.locations.columns.hostingType'),
      field: 'hosting_type',
      width: 160,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getLocationFilterValues('hosting_type', { labelFn: hostingTypeLabel }),
        labelFormatter: (value: string | null) => (value == null ? t('common:filters.blank') : hostingTypeLabel(value)),
        searchable: false,
      },
      valueFormatter: (p) => hostingTypeLabel(p.value),
      cellRenderer: ClickableCell,
    },
    {
      headerName: t('pages.locations.columns.providerCompany'),
      field: 'provider',
      minWidth: 200,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getLocationFilterValues('provider', { labelFn: providerLabel }),
        labelFormatter: (value: string | null) => (value == null ? t('common:filters.blank') : providerLabel(value)),
      },
      valueGetter: (params) => {
        const row = params.data as LocationRow | undefined;
        if (!row) return '';
        const category = hostingTypeCategory(row.hosting_type);
        if (category === 'on_prem') {
          return row.operating_company_name || '—';
        }
        if (row.provider) {
          return labelFor('serverProvider', row.provider) || row.provider;
        }
        return '—';
      },
      cellRenderer: ClickableCell,
    },
    {
      headerName: t('pages.locations.columns.country'),
      field: 'country_iso',
      width: 180,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getLocationFilterValues('country_iso', { labelFn: countryLabel }),
        labelFormatter: (value: string | null) => (value == null ? t('common:filters.blank') : countryLabel(value)),
      },
      valueFormatter: (p) => {
        const raw = (p.value || '').toString().toUpperCase();
        if (!raw) return '';
        const name = countryName(raw);
        return `${name} (${raw})`;
      },
      cellRenderer: ClickableCell,
    },
    { headerName: t('pages.locations.columns.city'), field: 'city', width: 160, filter: 'agTextColumnFilter', cellRenderer: ClickableCell },
    {
      headerName: t('pages.locations.columns.subLocations'),
      field: 'sub_locations',
      width: 130,
      filter: false,
      sortable: false,
      valueGetter: (params) => (params.data?.sub_locations || []).length,
      valueFormatter: (p) => countValueFormatter({ value: p.value ?? 0 }),
      cellRenderer: ClickableCell,
      cellStyle: {
        color: 'var(--kanap-text-secondary)',
        fontVariantNumeric: 'tabular-nums',
      },
    },
    {
      headerName: t('pages.locations.columns.assets'),
      field: 'servers_count',
      width: 110,
      filter: false,
      valueFormatter: (p) => countValueFormatter({ value: p.value ?? 0 }),
      cellRenderer: ClickableCell,
      cellStyle: {
        color: 'var(--kanap-text-secondary)',
        fontVariantNumeric: 'tabular-nums',
      },
    },
    { headerName: t('pages.locations.columns.created'), field: 'created_at', width: 160, filter: 'agDateColumnFilter', valueFormatter: (p: any) => formatShortInstantDate(p.value as string | null, locale), cellRenderer: ClickableCell },
  ];

  const canCreate = hasLevel('locations', 'member');
  const openNewLocation = () => navigate('/it/locations/new/overview');

  const actions = (
    <Stack direction="row" spacing={1}>
      {canCreate && (
        <Button variant="action-primary" onClick={openNewLocation}>
          {t('pages.locations.addLocation')}
        </Button>
      )}
    </Stack>
  );

  return (
    <>
      <PageHeader title={t('pages.locations.title')} actions={actions} />
      <ServerDataGrid<LocationRow>
        columns={columns}
        endpoint="/locations"
        showRowCount
        queryKey="locations"
        extraParams={gridParams}
        defaultSort={{ field: 'created_at', direction: 'DESC' }}
        enableSearch
        enableColumnChooser
        columnPreferencesKey="it-locations"
        onQueryStateChange={(state) => {
          lastQueryRef.current = { sort: state.sort, q: state.q || '', filters: state.filterModel || {} };
        }}
        emptyState={(
          <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="center" data-testid="locations-empty">
            <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('pages.locations.empty')}</Typography>
            {canCreate && (
              <Button variant="contained" size="small" onClick={openNewLocation}>
                {t('pages.locations.addLocation')}
              </Button>
            )}
          </Stack>
        )}
      />
    </>
  );
}
