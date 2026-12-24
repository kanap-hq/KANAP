import useApplicationClassificationCatalog from '../../hooks/useApplicationClassificationCatalog';
import React from 'react';
import { Alert, Box, Button, Stack, Tab, Tabs, Typography } from '@mui/material';
import { useInterfaceQuery } from '../../auth/useInterfaceQuery';
import { useNavigate, useSearchParams } from 'react-router-dom';
import SubdirectoryArrowRightIcon from '@mui/icons-material/SubdirectoryArrowRight';
import PageHeader from '../../components/PageHeader';
import { ReportFilter } from '../../components/reports/ReportLayout';
import MapFrame, {
  addressDepth, addressList, MapDepthField, MapLifecycleField, MapLoading, MapSelect, MapSettingsBar, MapSettingsGroup, MapSwitch, useMapTools, withAddress, type MapDepth,
} from '../../components/map-graph/MapFrame';
import ClusterMark from '../../components/workspace/ClusterMark';
import MultiChoiceField, { lookupFieldProps } from '../../components/fields/MultiChoiceField';
import { useLookupPicker } from '../../hooks/useLookupPicker';
import api from '../../api';
import InterfaceMapGraph, { LinkLabelMode, MapGraphLink, MapGraphNode, resolveLinkLabel } from './components/InterfaceMapGraph';
import useItOpsEnumOptions from '../../hooks/useItOpsEnumOptions';

import { useTranslation } from 'react-i18next';
import { classificationText } from '../../utils/applicationClassification';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { environmentLabel } from '../../utils/applicationEnvironments';
import { routeTypeLabel } from '../../utils/interfaceLegType';
import { deploymentLabelFull, type DeploymentLabelPieces } from '../../utils/deploymentLabel';
import { catalogOptionLabel } from '../../utils/catalogOffered';
import InstanceFilters from './components/interface-selection/InstanceFilters';
import {
  addressMapView, isInterfaceQueryRefusal, readInstanceSelection, withMapView, writeInstanceSelection, type InstanceSelection, type InterfaceMapView,
} from './components/interface-selection/instanceSelection';
import FlowPanel from './components/interface-map-target/FlowPanel';
import {
  applicationFlows, buildFlowGraph, flowId, flowsWithinDepth, linkFlows, type FlowMapInterface, type FlowMapResponse,
} from './components/interface-map-target/flowMap';
import { ApplicationFlows } from './components/interface-map-target/MapFlows';
import {
  buildTargetTechnicalGraph, deploymentFlows, technicalWithinDepth, usagePaths, type TargetMapResponse, type TargetMapUsage,
} from './components/interface-map-target/targetMap';
import { TargetDeploymentDetails, TargetEdgePanel } from './components/interface-map-target/TargetTechnicalPanels';
import { textTabsSx, textTabSx } from '../../theme/formSx';

type GraphData = {
  nodes: MapGraphNode[];
  links: MapGraphLink[];
};

type ApplicationMapSummary = {
  id: string;
  /** The application's APP-n, its page's address. */
  reference?: string | null;
  name: string;
  description: string | null;
  editor: string | null;
  criticality: string;
  /** A cluster comes with its members: they carry `inherited` and the clusters in `via_clusters`. */
  /** `asset_reference`: the server's AST-n, its page's address. */
  assigned_servers: Array<{
    id: string; asset_reference?: string | null; name: string; environment: string; is_cluster?: boolean; inherited?: boolean; via_clusters?: Array<{ id: string; name: string }>;
    /** The deployment the server runs and the pieces of its label (an environment may hold several). */
    app_instance_id?: string | null;
    deployment?: Omit<DeploymentLabelPieces, 'environment'> | null;
  }>;
  business_owners: Array<{ user_id: string; name: string; email?: string | null }>;
  it_owners: Array<{ user_id: string; name: string; email?: string | null }>;
  support_contacts: Array<{ id?: string; contact_id: string; role?: string | null; contact?: { first_name?: string | null; last_name?: string | null; email?: string | null } }>;
  /** Servers are not readable without Infrastructure. */
  assigned_servers_withheld?: boolean;
};

const EMPTY_GRAPH: GraphData = { nodes: [], links: [] };
const DEPTHS: MapDepth[] = ['all', 1, 2, 3, 4, 5];
/** The interfaces without a type, as the server names them in `interface_types`. */
const NO_INTERFACE_TYPE = '-';

export default function InterfaceMapPage() {
  const { data: classificationCatalog } = useApplicationClassificationCatalog();
  const businessLabel = (code?: string | null) => classificationCatalog?.businessCriticalityLevels.find((item) => item.code === code)?.label || code || classificationText('Not set');
  const { t } = useTranslation(['it', 'common']);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [lifecycles, setLifecycles] = React.useState(() => (addressList(searchParams, 'lifecycles').length ? addressList(searchParams, 'lifecycles') : ['active']));
  // The companies the map keeps, by id (`companies` in the address): the interfaces one of whose companies is chosen.
  const [companyIds, setCompanyIds] = React.useState(() => addressList(searchParams, 'companies'));
  const companyPicker = useLookupPicker<{ id: string; name: string }>({ endpoint: '/companies/lookup', value: companyIds });
  // The types the map keeps, by code (`interface_types` in the address); none chosen shows them all.
  const [interfaceTypes, setInterfaceTypes] = React.useState(() => addressList(searchParams, 'interface_types'));
  const [focusInterfaceId, setFocusInterfaceId] = React.useState<string | null>(() => searchParams.get('focusInterfaceId'));
  const [focusPair, setFocusPair] = React.useState(() => searchParams.get('focusPairId'));
  const [focusBinding, setFocusBinding] = React.useState(() => searchParams.get('focusBindingId'));
  const [focusInstance, setFocusInstance] = React.useState(() => searchParams.get('focusInstanceId'));
  // The flows between applications (the default), or the instances between deployments. The address follows.
  const [view, setView] = React.useState<InterfaceMapView>(() => addressMapView(searchParams));
  const showMiddleware = searchParams.get('middleware') === '1';
  // What the links of the map are labelled with: the interface code (the default), its business
  // reference or its name. Kept in the page, so a filter or a view change leaves it alone.
  const [linkLabelMode, setLinkLabelMode] = React.useState<LinkLabelMode>('code');
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null);
  const [selectedLinkId, setSelectedLinkId] = React.useState<string | null>(null);
  const tools = useMapTools();
  const { byField, labelFor } = useItOpsEnumOptions();
  const [rootNodeIds, setRootNodeIds] = React.useState(() => addressList(searchParams, 'rootIds'));
  const [depthLimit, setDepthLimit] = React.useState(() => addressDepth(searchParams, DEPTHS));

  const interfaceTypeOptions = React.useMemo(() => [
    ...(byField.interfaceType || []).map((item) => ({ value: item.code, label: catalogOptionLabel(item, t) })),
    { value: NO_INTERFACE_TYPE, label: classificationText('Not set') },
  ], [byField.interfaceType, t]);

  // The attachment of the instances defaults to Prod; the flows have none.
  const attachment = searchParams.get('environment')?.trim().toLowerCase() || 'prod';
  const { environment: _attachment, ...selectionSettings } = React.useMemo<InstanceSelection>(
    () => readInstanceSelection(searchParams), [searchParams]);
  const selection: InstanceSelection = { ...selectionSettings, environment: attachment === 'all' ? undefined : attachment };
  const setSelection = (next: InstanceSelection) => {
    const params = withMapView(writeInstanceSelection(searchParams, next), view);
    params.set('environment', next.environment || 'all');
    setSearchParams(params, { replace: true });
    setSelectedNodeId(null);
  };
  // The same selection for the network connections of a link.
  const connectionParams = React.useMemo<Record<string, string>>(() => ({
    view: 'usages', environment: attachment, ...selectionSettings as Record<string, string>,
    ...(companyIds.length > 0 ? { companies: companyIds.join(',') } : {}),
  }), [attachment, selectionSettings, companyIds]);
  const environmentText = attachment === 'all' ? t('components.interfaceSelection.allEnvironments') : environmentLabel(t, attachment);

  const filters = {
    lifecycles: lifecycles.join(','),
    ...(companyIds.length > 0 ? { companies: companyIds.join(',') } : {}),
    ...(interfaceTypes.length > 0 ? { interface_types: interfaceTypes.join(',') } : {}),
  };
  const filterKey = [lifecycles, companyIds, interfaceTypes].map((values) => values.slice().sort().join(','));
  const flowQuery = useInterfaceQuery<FlowMapResponse>({
    queryKey: ['interface-map', 'flows', ...filterKey],
    enabled: view === 'flows',
    queryFn: async ({ signal }) => (await api.get<FlowMapResponse>('/interfaces/map', { signal, params: { view: 'flows', ...filters } })).data,
  });
  const instanceQuery = useInterfaceQuery<TargetMapResponse>({
    queryKey: ['interface-map', 'usages', attachment, ...filterKey, JSON.stringify(selectionSettings)],
    enabled: view === 'instances',
    queryFn: async ({ signal }) => (await api.get<TargetMapResponse>('/interfaces/map', {
      signal, params: { view: 'usages', ...selectionSettings, environment: attachment, ...filters },
    })).data,
  });
  const flowData = view === 'flows' ? flowQuery.data : undefined;
  const instanceData = view === 'instances' ? instanceQuery.data : undefined;
  const data = flowData ?? instanceData;
  const { isLoading, isError, error, refetch, isFetching } = view === 'flows' ? flowQuery : instanceQuery;
  const refused = isError && isInterfaceQueryRefusal(error);

  const flowGraph = React.useMemo(() => (flowData ? buildFlowGraph(t, flowData, showMiddleware) : undefined), [flowData, showMiddleware, t]);
  const graphData = React.useMemo<GraphData>(
    () => flowGraph ?? (instanceData ? buildTargetTechnicalGraph(t, instanceData) : EMPTY_GRAPH), [flowGraph, instanceData, t]);
  const targetTechnical = instanceData?.technical;
  const targetInterfaces = React.useMemo(() => new Map((instanceData?.interfaces ?? []).map((intf) => [intf.id, intf])), [instanceData]);

  const nodeOptions = React.useMemo(() => {
    const applicationsLabel = t('pages.maps.applications');
    const infraLabel = t('pages.interfaceMap.infraServices');
    const order: Record<string, number> = { [applicationsLabel]: 0, [infraLabel]: 1 };
    return graphData.nodes
      .map((n) => {
        const typeLabel = n.isMiddleware ? infraLabel : applicationsLabel;
        return {
          id: n.id,
          name: n.name,
          typeLabel,
          // Two deployments of an application are told apart by what designates them.
          label: n.detail ? `${n.name} · ${n.detail}` : n.name,
          group: typeLabel,
        };
      })
      .sort((a, b) => {
        const oa = order[a.typeLabel] ?? 99;
        const ob = order[b.typeLabel] ?? 99;
        if (oa !== ob) return oa - ob;
        return a.name.localeCompare(b.name);
      });
  }, [graphData.nodes, t]);

  // An application chosen on the flows stands for each of its deployments on the instances.
  const roots = React.useMemo(() => [...new Set(rootNodeIds.flatMap((id) => (graphData.nodes.some((node) => node.id === id) ? [id]
    : graphData.nodes.filter((node) => node.applicationId === id).map((node) => node.id))))], [graphData.nodes, rootNodeIds]);
  React.useEffect(() => {
    if (!data || roots.join() === rootNodeIds.join()) return;
    setRootNodeIds(roots);
    if (roots.length === 0) setDepthLimit('all');
  }, [roots, rootNodeIds, data]);

  React.useEffect(() => {
    if (rootNodeIds.length === 0 && depthLimit !== 'all') {
      setDepthLimit('all');
    }
  }, [rootNodeIds, depthLimit]);

  const filteredGraph = React.useMemo<GraphData>(() => {
    if (roots.length === 0 || depthLimit === 'all') return graphData;
    // Along the declared paths, never by mere neighbourhood.
    return targetTechnical ? technicalWithinDepth(graphData, targetTechnical.edges, roots, Number(depthLimit))
      : flowGraph ? flowsWithinDepth(flowGraph, roots, Number(depthLimit)) : graphData;
  }, [graphData, flowGraph, roots, depthLimit, targetTechnical]);

  React.useEffect(() => {
    if (!selectedNodeId || !data) return;
    if (!filteredGraph.nodes.some((node) => node.id === selectedNodeId)) {
      setSelectedNodeId(null);
    }
  }, [data, filteredGraph.nodes, selectedNodeId]);

  React.useEffect(() => {
    if (!selectedLinkId || !data) return;
    if (!filteredGraph.links.some((link) => link.id === selectedLinkId)) {
      setSelectedLinkId(null);
    }
  }, [data, filteredGraph.links, selectedLinkId]);

  const selectedNode = React.useMemo(
    () => (selectedNodeId ? filteredGraph.nodes.find((n) => n.id === selectedNodeId) || null : null),
    [filteredGraph.nodes, selectedNodeId],
  );

  const selectedLink = React.useMemo(
    () => (selectedLinkId ? filteredGraph.links.find((l) => l.id === selectedLinkId) || null : null),
    [filteredGraph.links, selectedLinkId],
  );

  // An application asks for all its deployments. Only a deployment's node limits the
  // protected server read to one deployment of the application.
  const applicationId = selectedNode?.applicationId || selectedNode?.id;
  const deploymentId = selectedNode?.applicationId ? selectedNode.id : undefined;
  const summary = useInterfaceQuery({
    queryKey: ['interface-map-summary', 'usages', applicationId, deploymentId],
    enabled: !!applicationId,
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const url = `/applications/${applicationId}/map-summary`;
      const params = deploymentId ? { view: 'usages', app_instance_id: deploymentId } : { view: 'usages' };
      return (await api.get<ApplicationMapSummary>(url, { params, signal })).data;
    },
  });

  // An address names an interface, or the exact usage of an instance: that one must match even when a shared
  // configuration has many interfaces, or its ID changed after detaching.
  const matchesFocus = (usage: TargetMapUsage) => (!focusBinding || usage.id === focusBinding)
    && (!focusInstance || usage.interface_instance_id === focusInstance)
    && (usage.interface_id === focusInterfaceId
      || targetInterfaces.get(usage.interface_id)?.interface_reference === focusInterfaceId?.toUpperCase());
  const focusUsage = (link: MapGraphLink) => targetTechnical?.edges.find((edge) => edge.id === link.id)?.usages
    .find((usage) => matchesFocus(usage) && (!link.bindingIds || link.bindingIds.includes(usage.id)));
  const matches = filteredGraph.links.filter((link) => {
    if (focusPair) return link.id === focusPair || (view === 'flows' && !!link.paths?.includes(focusPair));
    if (!focusInterfaceId) return false;
    return view === 'instances' ? !!focusUsage(link)
      : link.interfaceDbId === focusInterfaceId || link.interfaceReference === focusInterfaceId.toUpperCase();
  });
  // An interface with several flows asks which one; its instances open on their first leg.
  const focusFlows = view === 'flows' && !focusPair ? [...new Set(matches.flatMap((link) => link.paths ?? []))] : [];
  const focusMatch = focusFlows.length > 1 ? null : matches[0] ?? null;
  const applicationNames = React.useMemo(() => new Map((flowData?.nodes ?? []).map((app) => [app.id, app.name])), [flowData]);
  // A transformation within a single deployment is shown on the node itself.
  const internal = focusInterfaceId && focusBinding && targetTechnical?.nodes.find(node =>
    node.internal_usages.some(matchesFocus) && filteredGraph.nodes.some(visible => visible.id === node.id));
  React.useEffect(() => {
    if (isFetching || isError || (!focusMatch && !internal)) return;
    setSelectedLinkId(focusMatch ? focusMatch.id : null);
    setSelectedNodeId(internal ? internal.id : null);
    const usage = focusMatch && !focusBinding && !focusPair && view === 'instances' ? focusUsage(focusMatch) : undefined;
    if (usage) setFocusBinding(usage.id);
    setFocusPair(null);
    setFocusInterfaceId(null);
  }, [focusMatch, internal, isFetching, isError]);

  // An empty filtered graph alone cannot distinguish a hidden interface from one with nothing to draw.
  const missingFocus = (!!focusInterfaceId || !!focusPair) && matches.length === 0 && !isFetching && !isError && !focusMatch && !internal;
  const focus = useInterfaceQuery({
    queryKey: ['interface-map-focus', view, focusInterfaceId, !!focusBinding],
    enabled: missingFocus && /^(?:INT-\d+|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i.test(focusInterfaceId ?? ''),
    queryFn: async ({ signal }) => {
      const response = await api.get<{
        interface_reference: string; environment_coverage?: { environments: unknown[] };
        instances?: Array<{ id: string; usages: Array<{ id: string }> }>;
      }>(`/interfaces/${focusInterfaceId}`, { params: view === 'flows' ? {} : { include: focusBinding ? 'instances' : 'environment_coverage' }, signal });
      return response.data;
    },
    retry: false,
    gcTime: 0,
  });

  const focusMessage = () => {
    const ref = focus.data?.interface_reference;
    if (!ref || focus.isError) return t('pages.interfaceMap.unavailable');
    if (view === 'flows') {
      const incomplete = flowData?.interfaces.some((intf) => intf.interface_reference === ref && !intf.flows.length);
      return incomplete ? t('pages.interfaceMap.noFlow', { ref }) : t('pages.maps.filtered', { ref });
    }
    if (focusBinding) {
      if (!focus.data?.instances) return t('pages.interfaceMap.unavailable');
      const exists = focus.data.instances.some(row => (!focusInstance || row.id === focusInstance)
        && row.usages.some(u => u.id === focusBinding));
      return exists ? t('pages.interfaceMap.bindingFiltered', { ref }) : t('pages.interfaceMap.bindingMissing', { ref });
    }
    const environments = focus.data?.environment_coverage?.environments;
    if (!environments) return t('pages.interfaceMap.unavailable');
    return environments.length ? t('pages.maps.filtered', { ref }) : t('pages.interfaceMap.noBindings', { ref });
  };

  const selectedInterface = selectedLink ? flowData?.interfaces.find((intf) => intf.id === selectedLink.interfaceDbId) : undefined;
  const selectedTechnical = selectedLink ? targetTechnical?.edges.find(edge => edge.id === selectedLink.id) : undefined;
  const edge = selectedTechnical && selectedLink?.bindingIds
    ? { ...selectedTechnical, usage_count: selectedLink.bindingsCount,
      usages: selectedTechnical.usages.filter(usage => selectedLink.bindingIds!.includes(usage.id)) } : selectedTechnical;
  const selectedDeployment = selectedNode ? targetTechnical?.nodes.find((deployment) => deployment.id === selectedNode.id) : undefined;

  // Keep the requested usage within the first ten shown by the panel.
  const requested = edge?.usages.find(usage => usage.id === focusBinding);
  const selectedEdge = edge && requested && requested !== edge.usages[0]
    ? { ...edge, usages: [requested, ...edge.usages.filter(usage => usage !== requested)] } : edge;
  // A shared configuration carries several routes: the usage the address names highlights its own.
  const requestedPaths = React.useMemo(() => requested && usagePaths([requested]), [requested]);
  const shownUsage = requested ?? (edge?.usages.length === 1 ? edge.usages[0] : undefined) ?? selectedDeployment?.internal_usages.find(usage => usage.id === focusBinding);
  const shownInterface = shownUsage ? targetInterfaces.get(shownUsage.interface_id)?.interface_reference || shownUsage.interface_id
    : edge ? undefined : selectedLink?.interfaceReference || selectedLink?.interfaceDbId;
  const shownPair = selectedLink && !shownUsage ? selectedLink.id : undefined;
  React.useEffect(() => {
    if (focusInterfaceId || focusPair) return;
    const next = withMapView(withAddress(searchParams, {
      rootIds: rootNodeIds.join(','),
      depth: rootNodeIds.length && depthLimit !== 'all' ? String(depthLimit) : undefined,
      focusPairId: shownPair, focusInterfaceId: shownInterface, focusInstanceId: shownUsage?.interface_instance_id, focusBindingId: shownUsage?.id,
    }), view);
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true });
  }, [focusInterfaceId, focusPair, shownPair, shownInterface, shownUsage, view, rootNodeIds, depthLimit, searchParams, setSearchParams]);

  /** Selects a link or a node in place of what the address asked for, found or not. */
  const select = (linkId: string | null, nodeId: string | null) => {
    setSelectedLinkId(linkId);
    setSelectedNodeId(nodeId);
    setFocusPair(null);
    setFocusInterfaceId(null);
    setFocusInstance(null);
    setFocusBinding(null);
  };

  /** The applications chosen follow from one view to the other. */
  const openView = (next: InterfaceMapView) => {
    if (next === 'flows' && targetTechnical) {
      const applicationOf = new Map(targetTechnical.nodes.map((node) => [node.id, node.application_id]));
      setRootNodeIds([...new Set(rootNodeIds.map((id) => applicationOf.get(id) ?? id))]);
    }
    select(null, null);
    setView(next);
  };
  /** The instances of an interface, in every environment when the one shown has none. */
  const seeInstances = (intf: FlowMapInterface) => {
    openView('instances');
    setFocusInterfaceId(intf.interface_reference || intf.id);
    const shown = attachment === 'all' || intf.instance_environments.includes(attachment) ? attachment : 'all';
    setSearchParams(withMapView(writeInstanceSelection(searchParams, { environment: shown }), 'instances'), { replace: true });
  };

  const settingsBar = (
    <MapSettingsBar
      filters={<>
        <Tabs value={view} onChange={(_, next: InterfaceMapView) => openView(next)} aria-label={t('pages.maps.view')}
          sx={{ ...textTabsSx, alignSelf: 'flex-end', mb: '6px' }}>
          <Tab value="flows" label={t('workspace.interface.tabs.flow')} sx={textTabSx(view === 'flows')} />
          <Tab value="instances" label={t('workspace.interface.tabs.environments')} sx={textTabSx(view === 'instances')} />
        </Tabs>
        {view === 'instances' && <InstanceFilters value={selection} onChange={setSelection} />}
        <ReportFilter label={t('pages.interfaceMap.company')} width={180} fixedWidth>
          <MultiChoiceField<{ id: string; name: string }>
            {...lookupFieldProps(companyPicker.autocomplete)}
            size="small"
            options={companyPicker.options}
            value={companyPicker.selected}
            getOptionLabel={(option) => companyPicker.label(option, (company) => company.name ?? '')}
            getOptionKey={(option) => option.id}
            onChange={(chosen) => {
              companyPicker.remember(chosen);
              const ids = chosen.map((company) => company.id);
              setCompanyIds(ids);
              setSelectedNodeId(null);
              setSearchParams(withAddress(searchParams, { companies: ids.join(',') }), { replace: true });
            }}
            ariaLabel={t('pages.interfaceMap.company')}
            allLabel={t('pages.interfaceMap.allCompanies')}
            disabled={companyPicker.hydrating}
          />
        </ReportFilter>
        <ReportFilter label={t('pages.interfaces.columns.interfaceType')} width={170} fixedWidth>
          <MultiChoiceField
            size="small"
            options={interfaceTypeOptions}
            getOptionLabel={(option) => option.label}
            getOptionKey={(option) => option.value}
            isOptionEqualToValue={(a, b) => a.value === b.value}
            value={interfaceTypes.map((value) => interfaceTypeOptions.find((option) => option.value === value)
              ?? { value, label: labelFor('interfaceType', value) || value })}
            onChange={(chosen) => {
              const codes = chosen.map((option) => option.value);
              setInterfaceTypes(codes);
              setSelectedNodeId(null);
              setSearchParams(withAddress(searchParams, { interface_types: codes.join(',') }), { replace: true });
            }}
            ariaLabel={t('pages.interfaces.columns.interfaceType')}
            allLabel={t('pages.interfaceMap.allTypes')}
          />
        </ReportFilter>
        <MapLifecycleField
          value={lifecycles}
          onChange={(codes) => {
            setLifecycles(codes);
            setSearchParams(withAddress(searchParams, { lifecycles: codes.join(',') }), { replace: true });
          }}
        />
        <MapSettingsGroup>
          <ReportFilter label={t('pages.maps.applications')} width={210} fixedWidth>
            <MultiChoiceField
              size="small"
              options={nodeOptions}
              groupBy={(opt) => opt.group}
              getOptionLabel={(opt) => opt.label}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              value={nodeOptions.filter((opt) => rootNodeIds.includes(opt.id))}
              onChange={(val) => {
                const nextIds = val.map((v) => v.id);
                setRootNodeIds(nextIds);
                if (nextIds.length > 0 && depthLimit === 'all') setDepthLimit(1);
              }}
              ariaLabel={t('pages.maps.applications')}
              allLabel={t('pages.maps.allApplications')}
            />
          </ReportFilter>
          <MapDepthField value={depthLimit} choices={DEPTHS} onChange={setDepthLimit} needs={rootNodeIds.length ? null : t('pages.interfaceMap.depthNeedsApplication')} />
        </MapSettingsGroup>
      </>}
      drawing={<>
        <MapSelect<LinkLabelMode>
          label={t('pages.maps.linkLabel')}
          width={165}
          value={linkLabelMode}
          options={[
            { value: 'code', label: t('pages.interfaces.columns.interfaceCode') },
            { value: 'reference', label: t('pages.interfaces.columns.reference') },
            { value: 'name', label: t('common.name') },
          ]}
          onChange={setLinkLabelMode}
        />
        {view === 'flows' && <MapSwitch
          label={t('pages.interfaceMap.showMiddleware')}
          checked={showMiddleware}
          onChange={(checked) => setSearchParams(withAddress(searchParams, { middleware: checked ? '1' : undefined }), { replace: true })}
        />}
      </>}
    />
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <PageHeader
        title={t('pages.interfaceMap.title')}
        actions={isFetching && <Typography variant="caption" color="text.disabled">{t('pages.maps.updating')}</Typography>}
      />
      {settingsBar}
      {isLoading && <MapLoading>{view === 'flows' ? t('pages.interfaceMap.buildingFlows') : attachment === 'all' ? t('pages.interfaceMap.buildingAll') : t('pages.interfaceMap.building', { env: environmentText })}</MapLoading>}
      {refused && (
        <Alert
          severity="warning"
          action={<Button color="inherit" size="small" onClick={() => setSelection({})}>{t('components.interfaceSelection.clear')}</Button>}
          sx={{ mb: 2 }}
        >
          {t('components.interfaceSelection.invalid')}
        </Alert>
      )}
      {!isLoading && isError && !refused && (
        <Alert
          severity="error"
          action={<Button color="inherit" size="small" onClick={() => refetch()}>{t('common:buttons.retry')}</Button>}
          sx={{ mb: 2 }}
        >
          {error instanceof Error ? error.message : t('pages.interfaceMap.loadFailed')}
        </Alert>
      )}
      {focusFlows.length > 1 && !isFetching && !isError && (
        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mb: 1 }}>
          {flowData!.interfaces.flatMap((intf) => intf.flows.filter((flow) => focusFlows.includes(flowId(intf, flow))).map((flow) => (
            <Button key={flowId(intf, flow)} size="small" variant="outlined" onClick={() => select(matches.find((link) => link.paths?.includes(flowId(intf, flow)))!.id, null)}>
              {applicationNames.get(flow.source_application_id)} → {applicationNames.get(flow.target_application_id)} · {routeTypeLabel(t, flow.route)}
            </Button>
          )))}
        </Stack>
      )}
      {missingFocus && !focus.isFetching && (
        <Alert severity="info" sx={{ mb: 2 }} action={focus.data?.interface_reference && !focus.isError ? (
          <Button size="small" color="inherit"
            onClick={() => navigate(`/it/interfaces/${focus.data!.interface_reference}/${view === 'flows' ? 'flow' : 'environments'}`)}>
            {t(view === 'flows' ? 'workspace.interface.tabs.flow' : 'workspace.interface.tabs.environments')}
          </Button>
        ) : undefined}>
          {focusMessage()}
        </Alert>
      )}
      {!focusInterfaceId && !isLoading && !isError && !!data && filteredGraph.nodes.length === 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {t('pages.interfaceMap.empty')}
        </Alert>
      )}
      {!isLoading && !isError && filteredGraph.nodes.length > 0 && (
        <MapFrame
          tools={tools}
          graph={(view) => (
            <InterfaceMapGraph
              {...view}
              nodes={filteredGraph.nodes}
              links={filteredGraph.links}
              selectedNodeId={selectedNodeId}
              selectedLinkId={selectedLinkId}
              selectedPaths={requestedPaths}
              linkLabelMode={linkLabelMode}
              onSelectNode={(id) => select(null, id)}
              onSelectLink={(id) => select(id, null)}
              onClearSelection={() => select(null, null)}
            />
          )}
          panel={(selectedNode || selectedLink) && {
            title: selectedNode ? t('pages.interfaceMap.applicationDetails') : t('pages.interfaceMap.interfaceDetails'),
            onClose: () => select(null, null),
            content: <>
              {selectedNode && (
                <Stack spacing={1.25}>
                  <Typography variant="h6">{selectedNode.name}</Typography>
                  {(() => {
                    const sides = flowData ? applicationFlows(flowData, selectedNode.id) : instanceData ? deploymentFlows(instanceData, selectedNode.id) : [];
                    const flows = <ApplicationFlows sides={sides} group={data?.group_company_ids} />;
                    return selectedDeployment
                      ? <TargetDeploymentDetails deployment={selectedDeployment} interfaces={targetInterfaces} group={data?.group_company_ids}>{flows}</TargetDeploymentDetails> : flows;
                  })()}
                  {(() => {
                    const criticalityLabel = businessLabel(summary?.data?.criticality ?? selectedNode.criticality);
                    return (
                      <Stack spacing={0.75}>
                        {summary.isLoading && (
                          <Typography variant="body2" color="text.secondary">{t('pages.maps.loadingDetails')}</Typography>
                        )}
                        {summary.isError && (
                          <Typography variant="body2" color="error">{getApiErrorMessage(summary.error, t, t('messages.loadApplicationFailed'))}</Typography>
                        )}
                        <Typography variant="body2"><strong>{t('pages.interfaceMap.description')}</strong> {summary?.data?.description || '—'}</Typography>
                        <Typography variant="body2"><strong>{t('pages.interfaceMap.publisher')}</strong> {summary?.data?.editor || '—'}</Typography>
                        <Typography variant="body2"><strong>{t('pages.maps.criticalityLabel')}</strong> {criticalityLabel}</Typography>

                        <Box sx={{ mt: 0.75 }}>
                          <Typography variant="body2"><strong>{t('pages.interfaceMap.servers')}</strong></Typography>
                          {!summary.data ? null : !summary.data.assigned_servers_withheld && summary.data.assigned_servers?.length ? (
                            <Stack spacing={0.35} sx={{ mt: 0.5 }}>
                              {(() => {
                                const envOrder = ['prod', 'pre_prod', 'qa', 'test', 'dev', 'sandbox'];
                                // One group per deployment (an environment may hold several), titled by its label.
                                const grouped = summary.data.assigned_servers.reduce<Record<string, typeof summary.data.assigned_servers>>(
                                  (acc, server) => {
                                    const key = server.app_instance_id || server.environment;
                                    const list = acc[key] || [];
                                    list.push(server);
                                    acc[key] = list;
                                    return acc;
                                  },
                                  {},
                                );
                                const groupLabel = (key: string) => {
                                  const first = grouped[key][0];
                                  return deploymentLabelFull(t, { environment: first.environment, ...first.deployment, alone: first.deployment?.alone ?? true }, environmentLabel(t, first.environment));
                                };
                                return Object.keys(grouped)
                                  .sort((a, b) => (envOrder.indexOf(grouped[a][0].environment) - envOrder.indexOf(grouped[b][0].environment))
                                    || groupLabel(a).localeCompare(groupLabel(b), undefined, { sensitivity: 'base' }))
                                  .map((env) => (
                                    <Box key={env}>
                                      <Typography variant="caption" color="text.secondary">{groupLabel(env)}</Typography>
                                      <Stack spacing={0.25} sx={{ mt: 0.25 }}>
                                        {(() => {
                                          // The clusters first, each followed by the members that inherit it, then the other servers.
                                          // A server comes once per role: shown once, with the clusters of all its rows.
                                          const byId = new Map<string, (typeof grouped)[string][number]>();
                                          for (const srv of grouped[env]) {
                                            const seen = byId.get(srv.id);
                                            byId.set(srv.id, seen
                                              ? { ...seen, via_clusters: [...(seen.via_clusters ?? []), ...(srv.via_clusters ?? []).filter((via) => !(seen.via_clusters ?? []).some((known) => known.id === via.id))] }
                                              : srv);
                                          }
                                          const list = Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
                                          const clusters = list.filter((srv) => srv.is_cluster);
                                          const clusterIds = new Set(clusters.map((srv) => srv.id));
                                          const throughCluster = (srv: (typeof list)[number]) => (srv.via_clusters ?? []).some((via) => clusterIds.has(via.id));
                                          const serverButton = (srv: (typeof list)[number]) => (
                                            <Button
                                              variant="text"
                                              size="small"
                                              onClick={() => navigate(`/it/assets/${srv.asset_reference || srv.id}/overview`)}
                                              sx={{ justifyContent: 'flex-start', textAlign: 'left', px: 0, minWidth: 0 }}
                                            >
                                              {srv.name}
                                            </Button>
                                          );
                                          return [
                                            ...clusters.flatMap((cluster) => [
                                              <Box key={`${cluster.id}-${cluster.environment}`} sx={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                                                {serverButton(cluster)}
                                                <ClusterMark />
                                              </Box>,
                                              ...list
                                                .filter((srv) => !srv.is_cluster && (srv.via_clusters ?? []).some((via) => via.id === cluster.id))
                                                .map((member) => (
                                                  <Box key={`${cluster.id}-${member.id}`} sx={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0, pl: '12px' }}>
                                                    <SubdirectoryArrowRightIcon aria-hidden sx={(muiTheme) => ({ fontSize: 13, color: muiTheme.palette.kanap.text.tertiary })} />
                                                    {serverButton(member)}
                                                  </Box>
                                                )),
                                            ]),
                                            ...list
                                              .filter((srv) => !srv.is_cluster && !throughCluster(srv))
                                              .map((srv) => <Box key={`${srv.id}-${srv.environment}`}>{serverButton(srv)}</Box>),
                                          ];
                                        })()}
                                      </Stack>
                                    </Box>
                                  ));
                              })()}
                            </Stack>
                          ) : (
                            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                              {summary?.data?.assigned_servers_withheld ? t('pages.interfaceMap.technical.serversWithheld') : t('pages.interfaceMap.noServers')}
                            </Typography>
                          )}
                        </Box>

                        <Box sx={{ mt: 0.75 }}>
                          <Typography variant="body2"><strong>{t('pages.interfaceMap.businessOwners')}</strong></Typography>
                          {summary?.data?.business_owners?.length ? (
                            <Stack spacing={0.25} sx={{ mt: 0.35 }}>
                              {summary.data.business_owners.map((o) => (
                                <Typography key={o.user_id} variant="body2">
                                  {o.name}
                                </Typography>
                              ))}
                            </Stack>
                          ) : (
                            <Typography variant="body2" color="text.secondary">{t('pages.interfaceMap.noneListed')}</Typography>
                          )}
                        </Box>

                        <Box sx={{ mt: 0.25 }}>
                          <Typography variant="body2"><strong>{t('pages.interfaceMap.itOwners')}</strong></Typography>
                          {summary?.data?.it_owners?.length ? (
                            <Stack spacing={0.25} sx={{ mt: 0.35 }}>
                              {summary.data.it_owners.map((o) => (
                                <Typography key={o.user_id} variant="body2">
                                  {o.name}
                                </Typography>
                              ))}
                            </Stack>
                          ) : (
                            <Typography variant="body2" color="text.secondary">{t('pages.interfaceMap.noneListed')}</Typography>
                          )}
                        </Box>

                        <Box sx={{ mt: 0.25 }}>
                          <Typography variant="body2"><strong>{t('pages.interfaceMap.support')}</strong></Typography>
                          {summary?.data?.support_contacts?.length ? (
                            <Stack spacing={0.25} sx={{ mt: 0.35 }}>
                              {summary.data.support_contacts.map((c, idx) => {
                                const name = [c.contact?.first_name, c.contact?.last_name].filter(Boolean).join(' ').trim()
                                  || c.contact?.email
                                  || c.contact_id;
                                return (
                                  <Button
                                    key={`${c.contact_id}-${idx}`}
                                    variant="text"
                                    size="small"
                                    onClick={() => navigate(`/it/applications/${summary?.data?.reference || selectedNode.applicationId || selectedNode.id}/technical`)}
                                    sx={{ justifyContent: 'flex-start', textAlign: 'left', px: 0 }}
                                  >
                                    {name}{c.role ? ` (${c.role})` : ''}
                                  </Button>
                                );
                              })}
                            </Stack>
                          ) : (
                            <Typography variant="body2" color="text.secondary">{t('pages.interfaceMap.noSupport')}</Typography>
                          )}
                        </Box>

                        {!summary.isLoading && <Box sx={{ mt: 1 }}>
                          <Button
                            variant="contained"
                            size="small"
                            onClick={() => navigate(`/it/applications/${summary?.data?.reference || selectedNode.applicationId || selectedNode.id}/overview`)}
                          >
                            {t('pages.interfaceMap.openApplication')}
                          </Button>
                        </Box>}
                      </Stack>
                    );
                  })()}
                </Stack>
              )}

              {selectedLink && selectedEdge && (
                <Stack spacing={1}>
                  <Typography variant="h6">{resolveLinkLabel(selectedLink, 'code')}</Typography>
                  <TargetEdgePanel edge={selectedEdge} interfaces={targetInterfaces} group={data?.group_company_ids} params={connectionParams}
                    heading={t('pages.interfaceMap.infraConnections', { env: environmentText })} />
                </Stack>
              )}

              {selectedLink && selectedInterface && (
                <FlowPanel title={resolveLinkLabel(selectedLink, 'code')} intf={selectedInterface} flows={linkFlows(selectedInterface, selectedLink)}
                  names={applicationNames} group={data?.group_company_ids} criticality={businessLabel(selectedLink.criticality)}
                  onSeeInstances={() => seeInstances(selectedInterface)} />
              )}
            </>,
          }}
        />
      )}
    </Box>
  );
}
