import useApplicationClassificationCatalog from '../../hooks/useApplicationClassificationCatalog';
import React from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  FormControlLabel,
  IconButton,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { useInterfaceQuery } from '../../auth/useInterfaceQuery';
import { useNavigate, useSearchParams } from 'react-router-dom';
import PlayCircleOutlineIcon from '@mui/icons-material/PlayCircleOutline';
import PauseCircleOutlineIcon from '@mui/icons-material/PauseCircleOutline';
import CenterFocusStrongIcon from '@mui/icons-material/CenterFocusStrong';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import ZoomOutIcon from '@mui/icons-material/ZoomOut';
import GridOnIcon from '@mui/icons-material/GridOn';
import SubdirectoryArrowRightIcon from '@mui/icons-material/SubdirectoryArrowRight';
import PageHeader from '../../components/PageHeader';
import TextTooltip from '../../components/workspace/TextTooltip';
import { ReportFilter, reportFilterMenuProps, reportFilterSelectSx } from '../../components/reports/ReportLayout';
import { drawerMenuItemSx } from '../../theme/formSx';
import ClusterMark from '../../components/workspace/ClusterMark';
import MultiChoiceField, { lookupFieldProps } from '../../components/fields/MultiChoiceField';
import { useLookupPicker } from '../../hooks/useLookupPicker';
import api from '../../api';
import InterfaceMapGraph, { GraphControlsApi, LinkLabelMode, MapGraphLink, MapGraphNode, resolveLinkLabel } from './components/InterfaceMapGraph';
import useItOpsEnumOptions from '../../hooks/useItOpsEnumOptions';

import { useTranslation } from 'react-i18next';
import { classificationText } from '../../utils/applicationClassification';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { environmentLabel } from '../../utils/applicationEnvironments';
import { routeTypeLabel } from '../../utils/interfaceLegType';
import { deploymentLabelFull, type DeploymentLabelPieces } from '../../utils/deploymentLabel';
import { catalogOptionLabel } from '../../utils/catalogOffered';
import { STEP_LINE_HEIGHT } from '../../components/onboarding/stepLineHeight';
import InstanceFilters from './components/interface-selection/InstanceFilters';
import {
  isInterfaceQueryRefusal, readInstanceSelection, writeInstanceSelection, type InstanceSelection,
} from './components/interface-selection/instanceSelection';
import TargetInterfaceInstances from './components/interface-map-target/TargetInterfaceInstances';
import { ApplicationFlows } from './components/interface-map-target/MapFlows';
import {
  buildTargetBusinessGraph, buildTargetTechnicalGraph, linkFlows, technicalWithinDepth, type TargetMapResponse, type TargetMapUsage,
} from './components/interface-map-target/targetMap';
import TargetLinkConnections from './components/interface-map-target/TargetLinkConnections';
import { TargetDeploymentDetails, TargetEdgePanel } from './components/interface-map-target/TargetTechnicalPanels';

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
type DepthLimit = 'all' | 1 | 2 | 3 | 4 | 5;
const DEPTH_OPTIONS: DepthLimit[] = ['all', 1, 2, 3, 4, 5];
/** The interfaces without a type, as the server names them in `interface_types`. */
const NO_INTERFACE_TYPE = '-';

export default function InterfaceMapPage() {
  const { data: classificationCatalog } = useApplicationClassificationCatalog();
  const businessLabel = (code?: string | null) => classificationCatalog?.businessCriticalityLevels.find((item) => item.code === code)?.label || code || classificationText('Not set');
  const { t } = useTranslation(['it', 'common']);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [lifecycles, setLifecycles] = React.useState<string[]>(() => {
    const raw = searchParams.get('lifecycles');
    if (!raw) return ['active'];
    const parts = raw
      .split(',')
      .map((v) => v.trim())
      .filter((v) => v.length > 0);
    return parts.length > 0 ? parts : ['active'];
  });
  // The companies the map keeps, by id (`companies` in the address): the interfaces one of whose companies is chosen.
  const [companyIds, setCompanyIds] = React.useState<string[]>(() => (searchParams.get('companies') || '').split(',').map((v) => v.trim()).filter(Boolean));
  const companyPicker = useLookupPicker<{ id: string; name: string }>({ endpoint: '/companies/lookup', value: companyIds });
  // The types the map keeps, by code (`interface_types` in the address); none chosen shows them all.
  const [interfaceTypes, setInterfaceTypes] = React.useState<string[]>(() => (searchParams.get('interface_types') || '').split(',').map((v) => v.trim()).filter(Boolean));
  const [focusInterfaceId, setFocusInterfaceId] = React.useState<string | null>(() => searchParams.get('focusInterfaceId'));
  const [focusPair, setFocusPair] = React.useState(() => searchParams.get('focusPairId'));
  const focusBinding = searchParams.get('focusBindingId');
  const focusInstance = searchParams.get('focusInstanceId');
  const [viewMode, setViewMode] = React.useState<'business' | 'technical'>(() => focusBinding || searchParams.get('technical') === '1' ? 'technical' : 'business');
  // What the links of the map are labelled with: the interface code (the default), its business
  // reference or its name. Kept in the page, so a filter or a view change leaves it alone.
  const [linkLabelMode, setLinkLabelMode] = React.useState<LinkLabelMode>('code');
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null);
  const [selectedLinkId, setSelectedLinkId] = React.useState<string | null>(null);
  const [isFrozen, setIsFrozen] = React.useState<boolean>(false);
  const [autoCenterEnabled, setAutoCenterEnabled] = React.useState<boolean>(true);
  const zoomApiRef = React.useRef<{ zoomIn: () => void; zoomOut: () => void } | null>(null);
  const graphControlsRef = React.useRef<GraphControlsApi | null>(null);
  const { byField, labelFor } = useItOpsEnumOptions();
  const [rootNodeIds, setRootNodeIds] = React.useState<string[]>(() => {
    const raw = searchParams.get('rootIds');
    if (!raw) return [];
    return raw.split(',').map((v) => v.trim()).filter(Boolean);
  });
  const [depthLimit, setDepthLimit] = React.useState<DepthLimit>(() => {
    const raw = searchParams.get('depth');
    if (!raw) return 'all';
    if (raw === 'all') return 'all';
    const num = Number(raw);
    return [1, 2, 3, 4, 5].includes(num) ? (num as DepthLimit) : 'all';
  });
  const lifecycleOptions = React.useMemo(() => {
    const list = byField.lifecycleStatus || [];
    if (list.length === 0) return [{ label: t('pages.maps.active'), value: 'active' }];
    return list.map((item) => ({
      value: item.code,
      label: catalogOptionLabel(item, t),
    }));
  }, [byField.lifecycleStatus, t]);

  const interfaceTypeOptions = React.useMemo(() => [
    ...(byField.interfaceType || []).map((item) => ({ value: item.code, label: catalogOptionLabel(item, t) })),
    { value: NO_INTERFACE_TYPE, label: classificationText('Not set') },
  ], [byField.interfaceType, t]);

  // The attachment defaults to Prod. Only the technical view asks for deployments and edges.
  const attachment = searchParams.get('environment')?.trim().toLowerCase() || 'prod';
  const { environment: _attachment, ...selectionSettings } = React.useMemo<InstanceSelection>(
    () => readInstanceSelection(searchParams), [searchParams]);
  const selection: InstanceSelection = { ...selectionSettings, environment: attachment === 'all' ? undefined : attachment };
  const setSelection = (next: InstanceSelection) => {
    const params = writeInstanceSelection(searchParams, next);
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

  const { data, isLoading, isError, error, refetch, isFetching } = useInterfaceQuery<TargetMapResponse>({
    queryKey: ['interface-map', 'usages', viewMode, attachment, lifecycles.slice().sort().join(','), companyIds.slice().sort().join(','), interfaceTypes.slice().sort().join(','), JSON.stringify(selectionSettings)],
    queryFn: async ({ signal }) => {
      const response = await api.get<TargetMapResponse>('/interfaces/map', {
        signal,
        params: {
          view: 'usages', ...selectionSettings,
          environment: attachment,
          lifecycles: lifecycles.join(','),
          includeBindings: viewMode === 'technical',
          ...(companyIds.length > 0 ? { companies: companyIds.join(',') } : {}),
          ...(interfaceTypes.length > 0 ? { interface_types: interfaceTypes.join(',') } : {}),
        },
      });
      return response.data;
    },
  });
  const refused = isError && isInterfaceQueryRefusal(error);

  const graphData = React.useMemo<GraphData>(() => {
    if (!data) return EMPTY_GRAPH;
    return viewMode === 'business' ? buildTargetBusinessGraph(data) : buildTargetTechnicalGraph(t, data);
  }, [data, viewMode, t]);
  const targetTechnical = viewMode === 'technical' ? data?.technical : undefined;
  const targetInterfaces = React.useMemo(() => new Map((data?.interfaces ?? []).map((intf) => [intf.id, intf])), [data]);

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

  React.useEffect(() => {
    if (rootNodeIds.length === 0 || !data) return;
    const valid = rootNodeIds.filter((id) => graphData.nodes.some((n) => n.id === id));
    if (valid.length !== rootNodeIds.length) {
      setRootNodeIds(valid);
      if (valid.length === 0) setDepthLimit('all');
    }
  }, [graphData.nodes, rootNodeIds, data]);

  React.useEffect(() => {
    if (rootNodeIds.length === 0 && depthLimit !== 'all') {
      setDepthLimit('all');
    }
  }, [rootNodeIds, depthLimit]);

  const isPrimaryNode = React.useCallback((node: MapGraphNode) => !node.isMiddleware, []);

  const filteredGraph = React.useMemo<GraphData>(() => {
    if (rootNodeIds.length === 0 || depthLimit === 'all') {
      return graphData;
    }
    // Deployments: along the declared paths of the interface instances, never by mere neighbourhood.
    if (targetTechnical) return technicalWithinDepth(graphData, targetTechnical.edges, rootNodeIds, depthLimit);

    const nodeMap = new Map<string, MapGraphNode>();
    graphData.nodes.forEach((n) => nodeMap.set(n.id, n));

    const adjacency = new Map<string, Set<string>>();
    graphData.links.forEach((l) => {
      const sid = typeof l.source === 'object' ? (l.source as any).id : l.source;
      const tid = typeof l.target === 'object' ? (l.target as any).id : l.target;
      if (!nodeMap.has(sid) || !nodeMap.has(tid)) return;
      if (!adjacency.has(sid)) adjacency.set(sid, new Set());
      if (!adjacency.has(tid)) adjacency.set(tid, new Set());
      adjacency.get(sid)!.add(tid);
      adjacency.get(tid)!.add(sid);
    });

    const queue: Array<{ id: string; depth: number }> = [];
    const visited = new Map<string, number>();
    rootNodeIds.forEach((id) => {
      if (!nodeMap.has(id)) return;
      visited.set(id, 0);
      queue.push({ id, depth: 0 });
    });

    while (queue.length > 0) {
      const { id, depth } = queue.shift()!;
      const neighbors = adjacency.get(id);
      if (!neighbors) continue;
      neighbors.forEach((nbrId) => {
        const nbrNode = nodeMap.get(nbrId);
        if (!nbrNode) return;
        const nextDepth = depth + (isPrimaryNode(nbrNode) ? 1 : 0);
        if (nextDepth > depthLimit) return;
        const prevDepth = visited.get(nbrId);
        if (prevDepth === undefined || nextDepth < prevDepth) {
          visited.set(nbrId, nextDepth);
          queue.push({ id: nbrId, depth: nextDepth });
        }
      });
    }

    const includedIds = new Set<string>(visited.keys());
    const nodes = graphData.nodes.filter((n) => includedIds.has(n.id));
    const links = graphData.links.filter((l) => {
      const sid = typeof l.source === 'object' ? (l.source as any).id : l.source;
      const tid = typeof l.target === 'object' ? (l.target as any).id : l.target;
      return includedIds.has(sid) && includedIds.has(tid);
    });
    return { nodes, links };
  }, [graphData, rootNodeIds, depthLimit, isPrimaryNode, targetTechnical]);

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

  // The business node asks for all deployments. Only a technical node limits the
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

  // An old link names just the interface. A technical link must match its exact usage,
  // even when a shared configuration has many interfaces, or its ID changed after detaching.
  const matchesFocus = (usage: TargetMapUsage) => usage.id === focusBinding
    && (!focusInstance || usage.interface_instance_id === focusInstance)
    && (usage.interface_id === focusInterfaceId
      || targetInterfaces.get(usage.interface_id)?.interface_reference === focusInterfaceId?.toUpperCase());
  const focusEdge = focusInterfaceId && focusBinding && targetTechnical?.edges.find(edge => edge.usages.some(matchesFocus));
  const matches = filteredGraph.links.filter(link => {
    if (focusBinding && focusInterfaceId) return link.id === (focusEdge && focusEdge.id) && (!link.bindingIds || link.bindingIds.includes(focusBinding));
    if (focusPair) return link.id === focusPair;
    return !!focusInterfaceId && (link.interfaceDbId === focusInterfaceId || link.interfaceReference === focusInterfaceId.toUpperCase());
  });
  const focusMatch = matches.length === 1 ? matches[0] : null;
  const endpointName = (end: MapGraphLink['source']) => typeof end === 'string'
    ? filteredGraph.nodes.find(node => node.id === end)?.name : end.name;
  // A transformation within a single deployment is shown on the node itself.
  const internal = focusInterfaceId && focusBinding && targetTechnical?.nodes.find(node =>
    node.internal_usages.some(matchesFocus) && filteredGraph.nodes.some(visible => visible.id === node.id));
  React.useEffect(() => {
    if (isFetching || isError || (!focusMatch && !internal)) return;
    setSelectedLinkId(focusMatch ? focusMatch.id : null);
    setSelectedNodeId(internal ? internal.id : null);
    setFocusPair(null);
    setFocusInterfaceId(null);
  }, [focusMatch, internal, isFetching, isError]);

  // An empty filtered graph alone cannot distinguish a hidden route from a missing binding.
  const missingFocus = (!!focusInterfaceId || !!focusPair) && matches.length === 0 && !isFetching && !isError && !focusMatch && !internal;
  const focus = useInterfaceQuery({
    queryKey: ['interface-map-focus', focusInterfaceId, !!focusBinding],
    enabled: missingFocus && /^(?:INT-\d+|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i.test(focusInterfaceId ?? ''),
    queryFn: async ({ signal }) => {
      const response = await api.get<{
        interface_reference: string; environment_coverage?: { environments: unknown[] };
        instances?: Array<{ id: string; usages: Array<{ id: string }> }>;
      }>(`/interfaces/${focusInterfaceId}`, { params: { include: focusBinding ? 'instances' : 'environment_coverage' }, signal });
      return response.data;
    },
    retry: false,
    gcTime: 0,
  });

  const focusMessage = () => {
    const ref = focus.data?.interface_reference;
    if (!ref || focus.isError) return t('pages.interfaceMap.unavailable');
    if (focusBinding) {
      if (!focus.data?.instances) return t('pages.interfaceMap.unavailable');
      const exists = focus.data.instances.some(row => (!focusInstance || row.id === focusInstance)
        && row.usages.some(u => u.id === focusBinding));
      return exists ? t('pages.interfaceMap.bindingFiltered', { ref }) : t('pages.interfaceMap.bindingMissing', { ref });
    }
    const environments = focus.data?.environment_coverage?.environments;
    if (!environments) return t('pages.interfaceMap.unavailable');
    return environments.length ? t('pages.interfaceMap.filtered', { ref }) : t('pages.interfaceMap.noBindings', { ref });
  };

  const selectedTargetInterface = selectedLink && viewMode === 'business' ? targetInterfaces.get(selectedLink.interfaceDbId) : undefined;
  const selectedTechnical = selectedLink ? targetTechnical?.edges.find(edge => edge.id === selectedLink.id) : undefined;
  const edge = selectedTechnical && selectedLink?.bindingIds
    ? { ...selectedTechnical, usage_count: selectedLink.bindingsCount,
      usages: selectedTechnical.usages.filter(usage => selectedLink.bindingIds!.includes(usage.id)) } : selectedTechnical;
  const selectedDeployment = selectedNode ? targetTechnical?.nodes.find((deployment) => deployment.id === selectedNode.id) : undefined;

  // Keep the requested usage within the first ten shown by the panel.
  const requested = edge?.usages.find(usage => usage.id === focusBinding);
  const selectedEdge = edge && requested && requested !== edge.usages[0]
    ? { ...edge, usages: [requested, ...edge.usages.filter(usage => usage !== requested)] } : edge;
  const shownUsage = requested ?? (edge?.usages.length === 1 ? edge.usages[0] : undefined) ?? selectedDeployment?.internal_usages.find(usage => usage.id === focusBinding);
  const shownInterface = shownUsage ? targetInterfaces.get(shownUsage.interface_id)?.interface_reference || shownUsage.interface_id
    : edge ? undefined : selectedLink?.interfaceReference || selectedLink?.interfaceDbId;
  const shownPair = selectedLink && !shownUsage && (edge || selectedLink.instanceIds) ? selectedLink.id : undefined;
  React.useEffect(() => {
    if (focusInterfaceId || focusPair) return;
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries({
      // A deployment root only exists in technical view, even when no binding is selected.
      technical: (rootNodeIds.length || shownPair) && viewMode === 'technical' ? '1' : undefined,
      rootIds: rootNodeIds.join(','),
      depth: rootNodeIds.length && depthLimit !== 'all' ? String(depthLimit) : undefined,
      focusPairId: shownPair, focusInterfaceId: shownInterface, focusInstanceId: shownUsage?.interface_instance_id, focusBindingId: shownUsage?.id,
    })) {
      if (value) next.set(key, value); else next.delete(key);
    }
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true });
  }, [focusInterfaceId, focusPair, shownPair, shownInterface, shownUsage, viewMode, rootNodeIds, depthLimit, searchParams, setSearchParams]);

  const lifecycleSelectValue = lifecycles.length > 0 ? lifecycles : ['active'];

  const settingsBar = (
    <Stack
      direction="row"
      useFlexGap
      alignItems="flex-end"
      justifyContent="space-between"
      sx={{ flexWrap: 'wrap', columnGap: 3, rowGap: 1.5, mb: 2, px: 2, py: 1.5, bgcolor: 'kanap.bg.drawer', border: '1px solid', borderColor: 'kanap.border.soft', borderRadius: '8px' }}
    >
      {/* What the map keeps, then how it is drawn. */}
      <Stack direction="row" useFlexGap alignItems="flex-end" sx={{ flexWrap: 'wrap', columnGap: 1.5, rowGap: 1.5 }}>
        <InstanceFilters value={selection} onChange={setSelection} />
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
              const next = new URLSearchParams(searchParams);
              if (ids.length > 0) next.set('companies', ids.join(','));
              else next.delete('companies');
              setSearchParams(next, { replace: true });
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
              const next = new URLSearchParams(searchParams);
              if (codes.length > 0) next.set('interface_types', codes.join(','));
              else next.delete('interface_types');
              setSearchParams(next, { replace: true });
            }}
            ariaLabel={t('pages.interfaces.columns.interfaceType')}
            allLabel={t('pages.interfaceMap.allTypes')}
          />
        </ReportFilter>
        <ReportFilter label={t('common.lifecycle')} width={150} fixedWidth>
          <MultiChoiceField
            size="small"
            options={lifecycleOptions}
            getOptionLabel={(option) => option.label}
            getOptionKey={(option) => option.value}
            isOptionEqualToValue={(a, b) => a.value === b.value}
            value={lifecycleSelectValue.map((value) => lifecycleOptions.find((option) => option.value === value)
              ?? { value, label: labelFor('lifecycleStatus', value) || value })}
            onChange={(chosen) => {
              // Nothing ticked falls back on the active interfaces.
              const normalized = chosen.length > 0 ? chosen.map((option) => option.value) : ['active'];
              setLifecycles(normalized);
              const next = new URLSearchParams(searchParams);
              next.set('environment', attachment);
              next.set('lifecycles', normalized.join(','));
              setSearchParams(next, { replace: true });
            }}
            ariaLabel={t('common.lifecycle')}
          />
        </ReportFilter>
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
            allLabel={t('pages.interfaceMap.allApplications')}
          />
        </ReportFilter>
        {/* The depth counts from the applications chosen: without one, there is nothing to count from. */}
        <TextTooltip asChild title={rootNodeIds.length ? null : t('pages.interfaceMap.depthNeedsApplication')}>
          <Box>
            <ReportFilter label={t('pages.maps.depth')} width={90} fixedWidth>
              <TextField
                select
                variant="standard"
                size="small"
                value={depthLimit}
                disabled={rootNodeIds.length === 0}
                onChange={(e) => setDepthLimit(e.target.value === 'all' ? 'all' : (Number(e.target.value) as DepthLimit))}
                sx={reportFilterSelectSx}
                SelectProps={{ inputProps: { 'aria-label': t('pages.maps.depth') } }}
              >
                {DEPTH_OPTIONS.map((depth) => (
                  <MenuItem key={depth} value={depth} sx={drawerMenuItemSx}>
                    {depth === 'all' ? t('pages.maps.all') : depth}
                  </MenuItem>
                ))}
              </TextField>
            </ReportFilter>
          </Box>
        </TextTooltip>
      </Stack>
      <Stack direction="row" useFlexGap alignItems="flex-end" sx={{ flexWrap: 'wrap', columnGap: 2, rowGap: 1.5 }}>
        <ReportFilter label={t('pages.interfaceMap.linkLabel')} width={165} fixedWidth>
          <TextField
            select
            variant="standard"
            size="small"
            value={linkLabelMode}
            onChange={(e) => setLinkLabelMode(e.target.value as LinkLabelMode)}
            sx={reportFilterSelectSx}
            SelectProps={{ MenuProps: reportFilterMenuProps, inputProps: { 'aria-label': t('pages.interfaceMap.linkLabel') } }}
          >
            <MenuItem value="code" sx={drawerMenuItemSx}>{t('pages.interfaces.columns.interfaceCode')}</MenuItem>
            <MenuItem value="reference" sx={drawerMenuItemSx}>{t('pages.interfaces.columns.reference')}</MenuItem>
            <MenuItem value="name" sx={drawerMenuItemSx}>{t('common.name')}</MenuItem>
          </TextField>
        </ReportFilter>
        <FormControlLabel
          sx={{ mx: 0, height: 32 }}
          control={(
            <Switch
              size="small"
              checked={viewMode === 'technical'}
              onChange={(e) => {
                setViewMode(e.target.checked ? 'technical' : 'business');
                setFocusPair(null);
                setFocusInterfaceId(null);
                setSelectedNodeId(null);
              }}
            />
          )}
          label={<Typography sx={{ fontSize: 13, ml: 0.5 }}>{t('pages.interfaceMap.showMiddleware')}</Typography>}
        />
      </Stack>
    </Stack>
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <PageHeader
        title={t('pages.interfaceMap.title')}
        actions={isFetching && <Typography variant="caption" color="text.disabled">{t('pages.maps.updating')}</Typography>}
      />
      {settingsBar}
      {isLoading && (
        <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Stack spacing={2} alignItems="center">
            <CircularProgress size={32} />
            <Typography variant="body2" color="text.secondary">
              {attachment === 'all' ? t('pages.interfaceMap.buildingAll') : t('pages.interfaceMap.building', { env: environmentText })}
            </Typography>
          </Stack>
        </Box>
      )}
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
      {matches.length > 1 && !isFetching && !isError && (
        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mb: 1 }}>
          {matches.map(link => (
            <Button key={link.id} size="small" variant="outlined" onClick={() => {
              setSelectedNodeId(null);
              setSelectedLinkId(link.id);
              setFocusInterfaceId(null);
            }}>
              {endpointName(link.source)} → {endpointName(link.target)} · {routeTypeLabel(t, link.integrationRouteType)}
            </Button>
          ))}
        </Stack>
      )}
      {missingFocus && !focus.isFetching && (
        <Alert severity="info" sx={{ mb: 2 }} action={focus.data?.interface_reference && !focus.isError ? (
          <Button size="small" color="inherit"
            onClick={() => navigate(`/it/interfaces/${focus.data!.interface_reference}/environments`)}>
            {t('workspace.interface.tabs.environments')}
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
	        <Box
	          sx={{
	            height: `calc(100vh - 220px - ${STEP_LINE_HEIGHT})`,
	            minHeight: 400,
	            borderRadius: 2,
	            bgcolor: 'background.default',
	            border: '1px solid',
	            borderColor: 'divider',
	            overflow: 'hidden',
	            position: 'relative',
	            display: 'flex',
	          }}
	        >
	          <Box
	            sx={{
	              position: 'absolute',
	              left: 12,
	              top: 12,
	              zIndex: 2,
	              bgcolor: (theme) => alpha(theme.palette.background.paper, 0.9),
	              borderRadius: 2,
	              boxShadow: 1,
	              p: 0.5,
	            }}
	          >
	            <Stack spacing={0.5}>
	              <Tooltip placement="right" title={isFrozen ? t('pages.maps.unfreeze') : t('pages.maps.freeze')}>
	                <IconButton
	                  size="small"
	                  onClick={() => setIsFrozen((prev) => !prev)}
	                  color={isFrozen ? 'primary' : 'default'}
	                >
	                  {isFrozen ? <PlayCircleOutlineIcon fontSize="small" /> : <PauseCircleOutlineIcon fontSize="small" />}
	                </IconButton>
	              </Tooltip>
	              <Tooltip placement="right" title={autoCenterEnabled ? t('pages.maps.autoCenterOff') : t('pages.maps.autoCenterOn')}>
	                <IconButton
	                  size="small"
	                  onClick={() => setAutoCenterEnabled((prev) => !prev)}
	                  color={autoCenterEnabled ? 'primary' : 'default'}
	                >
	                  <CenterFocusStrongIcon fontSize="small" />
	                </IconButton>
	              </Tooltip>
	              <Tooltip placement="right" title={t('pages.maps.zoomIn')}>
	                <IconButton
	                  size="small"
	                  onClick={() => zoomApiRef.current?.zoomIn()}
	                >
	                  <ZoomInIcon fontSize="small" />
	                </IconButton>
	              </Tooltip>
	              <Tooltip placement="right" title={t('pages.maps.zoomOut')}>
	                <IconButton
	                  size="small"
	                  onClick={() => zoomApiRef.current?.zoomOut()}
	                >
	                  <ZoomOutIcon fontSize="small" />
	                </IconButton>
	              </Tooltip>
	              <Box sx={{ borderTop: '1px solid', borderColor: 'divider', my: 0.5 }} />
	              <Tooltip placement="right" title={t('pages.maps.snapToGrid')}>
	                <IconButton size="small" onClick={() => graphControlsRef.current?.snapToGrid()}>
	                  <GridOnIcon fontSize="small" />
	                </IconButton>
	              </Tooltip>
	              <Tooltip placement="right" title={t('pages.maps.exportSvg')}>
	                <IconButton size="small" onClick={() => graphControlsRef.current?.exportSvg()}>
	                  <Typography variant="caption" sx={{ fontWeight: 600, fontSize: '0.65rem', height: 20, display: 'flex', alignItems: 'center' }}>
	                    SVG
	                  </Typography>
	                </IconButton>
	              </Tooltip>
	              <Tooltip placement="right" title={t('pages.maps.exportPng')}>
	                <IconButton size="small" onClick={() => graphControlsRef.current?.exportPng()}>
	                  <Typography variant="caption" sx={{ fontWeight: 600, fontSize: '0.65rem', height: 20, display: 'flex', alignItems: 'center' }}>
	                    PNG
	                  </Typography>
	                </IconButton>
	              </Tooltip>
	            </Stack>
	          </Box>

	          <Box sx={{ flex: 1, minWidth: 0 }}>
	            <InterfaceMapGraph
	              nodes={filteredGraph.nodes}
	              links={filteredGraph.links}
	              selectedNodeId={selectedNodeId}
	              selectedLinkId={selectedLinkId}
	              linkLabelMode={linkLabelMode}
	              frozen={isFrozen}
	              autoCenter={autoCenterEnabled}
	              onSelectNode={(id) => {
	                setSelectedNodeId(id);
                setFocusPair(null);
                setFocusInterfaceId(null);
	                setSelectedLinkId(null);
              }}
              onSelectLink={(id) => {
                setSelectedLinkId(id);
                setSelectedNodeId(null);
                // A clicked link replaces the interface the address asked for, found or not.
                setFocusPair(null);
                setFocusInterfaceId(null);
              }}
	              onClearSelection={() => {
	                setSelectedNodeId(null);
	                setSelectedLinkId(null);
	              }}
	              onRegisterZoomControls={(api) => {
	                zoomApiRef.current = api;
	              }}
	              onRegisterGraphControls={(api) => {
	                graphControlsRef.current = api;
	              }}
	            />
	          </Box>
          {(selectedNode || selectedLink) && (
            <Box
              sx={{
                width: 360,
                maxWidth: '80%',
                overflowWrap: 'anywhere',
                borderLeft: (theme) => `1px solid ${theme.palette.divider}`,
                bgcolor: 'background.paper',
                p: 2,
                display: 'flex',
                flexDirection: 'column',
                gap: 1.5,
                minHeight: 0, overflowY: 'auto',
              }}
            >
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography variant="subtitle1">
                  {selectedNode ? t('pages.interfaceMap.applicationDetails') : t('pages.interfaceMap.interfaceDetails')}
                </Typography>
                <Button
                  size="small"
                  onClick={() => {
                    setSelectedNodeId(null);
                    setSelectedLinkId(null);
                  }}
                >
                  {t('common:buttons.close')}
                </Button>
              </Stack>

              {selectedNode && (
                <Stack spacing={1.25}>
                  <Typography variant="h6">{selectedNode.name}</Typography>
                  {(() => {
                    const flows = data && <ApplicationFlows data={data} nodeId={selectedNode.id} />;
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

              {selectedLink && !selectedEdge && (
                <Stack spacing={1}>
                  {/* The panel names the interface itself, whatever the label choice on the map:
                      its code is unique, while two interfaces can share a name. */}
                  <Typography variant="h6">{resolveLinkLabel(selectedLink, 'code')}</Typography>
                  {selectedLink.instanceIds && (
                    <Typography variant="body2">{endpointName(selectedLink.source)} → {endpointName(selectedLink.target)}</Typography>
                  )}
                  {selectedTargetInterface?.name && selectedTargetInterface.name !== resolveLinkLabel(selectedLink, 'code') && (
                    <Typography variant="body2">{selectedTargetInterface.name}</Typography>
                  )}
                  <Stack spacing={0.5}>
                    <Typography variant="body2">{t('pages.interfaceMap.criticalityValue', { value: businessLabel(selectedLink.criticality) })}</Typography>
                    <Typography variant="body2">{t('pages.interfaceMap.route', { value: routeTypeLabel(t, selectedLink.integrationRouteType) || '-' })}</Typography>
                    <Typography variant="body2">{t('pages.interfaceMap.bindings', { count: selectedLink.bindingsCount })}</Typography>
                    <Typography variant="body2">{t('pages.interfaceMap.viaMiddleware', { value: selectedLink.hasMiddleware ? t('enums.yesNo.yes') : t('enums.yesNo.no') })}</Typography>
                  </Stack>
                  {selectedTargetInterface && <TargetInterfaceInstances flows={linkFlows(selectedTargetInterface, selectedLink.id)} group={data?.group_company_ids} intf={{
                    ...selectedTargetInterface,
                    instances: selectedTargetInterface.instances.filter(instance =>
                      !selectedLink.instanceIds || selectedLink.instanceIds.includes(instance.interface_instance_id)),
                  }} />}
                  <TargetLinkConnections interfaceId={selectedLink.interfaceDbId} params={connectionParams} bindingIds={selectedLink.bindingIds}
                    heading={t('pages.interfaceMap.infraConnections', { env: environmentText })} />
	                  <Box sx={{ mt: 1 }}>
	                    <Button
	                      variant="contained"
	                      size="small"
                      onClick={() => {
                        navigate(`/it/interfaces/${selectedLink.interfaceReference || selectedLink.interfaceDbId}/overview`);
                      }}
                    >
                      {t('pages.interfaceMap.openInterface')}
                    </Button>
                  </Box>
                </Stack>
              )}
	            </Box>
	          )}
	        </Box>
	      )}
	    </Box>
	  );
}
