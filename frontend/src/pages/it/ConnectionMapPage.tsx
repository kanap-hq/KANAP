import useApplicationClassificationCatalog from '../../hooks/useApplicationClassificationCatalog';
import React from 'react';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import { useInterfaceQuery } from '../../auth/useInterfaceQuery';
import { useNavigate, useSearchParams } from 'react-router-dom';
import PageHeader from '../../components/PageHeader';
import MultiChoiceField from '../../components/fields/MultiChoiceField';
import MapFrame, {
  addressDepth, addressList, MapDepthField, MapLifecycleField, MapLoading, MapSelect, MapSettingsBar, MapSettingsGroup, MapSwitch, useMapTools, withAddress, type MapDepth,
} from '../../components/map-graph/MapFrame';
import { pathsWithinDepth, type MapPath } from '../../components/map-graph/mapPaths';
import { ReportFilter } from '../../components/reports/ReportLayout';
import ViaAssetNames from '../../components/workspace/ViaAssetNames';
import api from '../../api';
import useItOpsEnumOptions from '../../hooks/useItOpsEnumOptions';
import ConnectionMapInterfaceLinks from './components/connection-interface-links/ConnectionMapInterfaceLinks';
import ConnectionMapGraph, { type ClusterMembership, type ConnectionLabelMode, type ConnectionMapLink, type ConnectionMapNode } from './components/ConnectionMapGraph';
import { foldMembers, withImplicitMembers } from './connectionMapMembers';

import { useTranslation } from 'react-i18next';
import { classificationText } from '../../utils/applicationClassification';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { deploymentLabelNamesMore, type DeploymentLabelPieces } from '../../utils/deploymentLabel';
import DeploymentLabel from './components/DeploymentLabel';
import { APPLICATION_ENVIRONMENTS, compareEnvironments, environmentLabel } from '../../utils/applicationEnvironments';

type ApiConnectionMapNode = {
  id: string;
  name: string;
  kind: 'server' | 'cluster' | 'entity';
  is_cluster?: boolean;
  environment: string | null;
  network_segment: string | null;
  hosting_category: 'on_prem' | 'cloud' | null;
  graph_tier?: string | null;
  member_server_ids?: string[];
  implicit_member?: boolean;
};

type ApiConnectionMapLeg = {
  id: string;
  order_index: number;
  function_code: string | null;
  equipment_asset_id: string | null;
  equipment_entity_code: string | null;
  protocol_codes: string[];
  port_override: string | null;
  notes: string | null;
};

type ApiConnectionMapConnection = {
  id: string;
  connection_reference: string;
  name: string;
  purpose: string | null;
  topology: 'server_to_server' | 'multi_server';
  lifecycle: string;
  criticality: string;
  data_class: string;
  contains_pii: boolean;
  protocol_codes: string[];
  // Connection-level per-protocol port overrides (code -> port). Absent codes
  // fall back to the protocol's typical port.
  protocol_port_overrides?: Record<string, string>;
  source_asset_id: string | null;
  source_entity_code: string | null;
  destination_asset_id: string | null;
  destination_entity_code: string | null;
  // Legacy aliases still emitted by some endpoints for backwards compat:
  source_server_id?: string | null;
  destination_server_id?: string | null;
  server_ids: string[];
  legs?: ApiConnectionMapLeg[];
};

type AppWithServerAssignments = {
  id: string;
  name: string;
  lifecycle: string;
  environments: string[];
};

type ConnectionMapResponse = {
  environment: string;
  lifecycles: string[];
  nodes: ApiConnectionMapNode[];
  connections: ApiConnectionMapConnection[];
  clusterMemberships?: ClusterMembership[];
};

type GraphData = { nodes: ConnectionMapNode[]; links: ConnectionMapLink[] };

const EMPTY_GRAPH: GraphData = { nodes: [], links: [] };
const DEPTHS: MapDepth[] = ['all', 0, 1, 2, 3, 4, 5];

type ServerMapSummary = {
  id: string;
  name: string;
  kind: string;
  environment: string;
  operating_system: string | null;
  /** Zone of the first address's subnet, the same value as the asset list. */
  network_segment: string | null;
  ip_addresses: Array<{ type: string; ip: string; subnet_cidr: string | null }> | null;
  /** Real clusters this asset belongs to. Empty for a cluster and for an asset of no cluster. */
  clusters?: Array<{ id: string; name: string }>;
  location_reference: string | null;
  location_name: string | null;
  /** A member also lists what its clusters carry: `inherited`, with the clusters in `via_clusters`. */
  /** `reference`: the application's APP-n, its page's address. */
  assigned_applications_withheld?: boolean;
  assigned_applications: Array<{
    id: string; reference?: string | null; name: string; environment: string; inherited?: boolean; via_clusters?: Array<{ id: string; name: string }>;
    /** Its deployment and the pieces of its label (an environment may hold several). */
    app_instance_id?: string | null;
    deployment?: Omit<DeploymentLabelPieces, 'environment'> | null;
  }>;
  is_cluster?: boolean;
  /** The server's AST-n, its page's address. */
  asset_reference?: string | null;
};

/** The addresses the panel lists, in stored order, skipping a blank one. */
function summaryIpText(addresses: ServerMapSummary['ip_addresses'] | undefined): string {
  return (addresses ?? [])
    .map((entry) => String(entry?.ip ?? '').trim())
    .filter((ip) => ip.length > 0)
    .join(', ');
}

/** `entityName` gives an entity node the entity's name in the reader's language (its id is `entity:<code>`). */
export function toGraphNodes(nodes: ApiConnectionMapNode[], entityName: (code: string) => string | undefined = () => undefined): ConnectionMapNode[] {
  return nodes.map((n) => {
    const isCluster = n.kind === 'cluster' || (n as any).is_cluster;
    return {
      id: n.id,
      name: (n.kind === 'entity' && n.id.startsWith('entity:') ? entityName(n.id.slice('entity:'.length)) : undefined) || n.name,
      kind: isCluster ? 'cluster' : n.kind,
      isCluster,
      environment: n.environment,
      networkSegment: n.network_segment,
      hostingCategory: n.hosting_category,
      graphTier: n.graph_tier || null,
      implicitMember: !!n.implicit_member,
    } as ConnectionMapNode;
  });
}

/** The links the map draws, and each connection as the path they make: its ends count a step, the equipment it crosses none. */
function buildLinks(
  connections: ApiConnectionMapConnection[],
  showMultiServer: boolean,
  showLayers: boolean,
  typicalPortsByCode: Map<string, string>,
  /** The protocols in the reader's language, as the list names them. */
  protocolNames: Map<string, string>,
): { links: ConnectionMapLink[]; paths: Map<string, MapPath> } {
  const computeTypicalPorts = (
    codes: string[] | undefined | null,
    override?: string | null,
    overridesByCode?: Record<string, string> | null,
  ): string | undefined => {
    const overrideVal = (override || '').trim();
    if (overrideVal) return overrideVal;
    const ports: string[] = [];
    (codes || []).forEach((code) => {
      const perCode = (overridesByCode?.[code] || '').trim();
      const port = perCode || typicalPortsByCode.get(code);
      if (port) ports.push(port);
    });
    if (ports.length === 0) return undefined;
    // Deduplicate individual port tokens for readability
    const tokens = ports
      .join(',')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    const uniq = Array.from(new Set(tokens));
    return uniq.join(', ');
  };

  const namesOf = (codes: string[] | null | undefined) => (codes ?? []).map((code) => protocolNames.get(code) || code);

  const links: ConnectionMapLink[] = [];
  const paths = new Map<string, MapPath>();
  const addPath = (id: string, points: Array<string | null>, ends: Array<string | null> = points) => {
    const nodes = points.filter((point): point is string => !!point);
    const known = ends.filter((end): end is string => !!end);
    paths.set(id, { nodes, ends: new Set(known.length > 0 ? known : nodes) });
  };
  connections.forEach((conn) => {
    if (conn.topology === 'multi_server' && !showMultiServer) return;

    const base = {
      connectionDbId: conn.id,
      paths: [conn.id],
      connectionReference: conn.connection_reference,
      name: conn.name,
      purpose: conn.purpose,
      typicalPorts: computeTypicalPorts(conn.protocol_codes, null, conn.protocol_port_overrides),
      lifecycle: conn.lifecycle,
      criticality: conn.criticality,
      dataClass: conn.data_class,
      containsPii: !!conn.contains_pii,
      topology: conn.topology,
      protocolLabels: namesOf(conn.protocol_codes),
    };

    const legs = Array.isArray(conn.legs) ? conn.legs : [];
    if (showLayers && legs.length > 0) {
      // New hop-chain model: source → hop[0].equipment → hop[1].equipment → ... → destination.
      // Build the full ordered list of points along the path, then create one link per segment.
      const sortedHops = [...legs].sort((a, b) => (a.order_index || 0) - (b.order_index || 0));
      const pathStart =
        conn.source_asset_id || (conn.source_entity_code ? `entity:${conn.source_entity_code}` : null);
      const pathEnd =
        conn.destination_asset_id || (conn.destination_entity_code ? `entity:${conn.destination_entity_code}` : null);

      // Sequence: [start, hop[0].equipment, hop[1].equipment, ..., end]. A hop still without its
      // equipment is left out: the path goes on to the next point.
      const points: Array<{ id: string; hopRef?: ApiConnectionMapLeg }> = [];
      if (pathStart) points.push({ id: pathStart });
      for (const hop of sortedHops) {
        const hopPointId =
          hop.equipment_asset_id ||
          (hop.equipment_entity_code ? `entity:${hop.equipment_entity_code}` : null);
        if (hopPointId) points.push({ id: hopPointId, hopRef: hop });
      }
      if (pathEnd) points.push({ id: pathEnd });
      addPath(conn.id, points.map((point) => point.id), [pathStart, pathEnd]);

      for (let i = 0; i < points.length - 1; i += 1) {
        const from = points[i].id;
        const to = points[i + 1].id;
        // The link's protocol/port label reflects what's flowing into the next point,
        // i.e., the protocol of the upstream hop (or the connection's default for the
        // very first segment).
        const upstream = points[i].hopRef;
        const segmentCodes = upstream?.protocol_codes && upstream.protocol_codes.length > 0
          ? upstream.protocol_codes
          : conn.protocol_codes;
        const segmentPorts = computeTypicalPorts(
          segmentCodes,
          upstream?.port_override || null,
          conn.protocol_port_overrides,
        );
        const linkSuffix = upstream ? `hop-${upstream.id}` : 'origin';
        links.push({
          ...base,
          id: `${conn.id}-${linkSuffix}-${i}`,
          source: from,
          target: to,
          protocolLabels: namesOf(segmentCodes),
          typicalPorts: segmentPorts || base.typicalPorts,
        });
      }
      return;
    }

    if (conn.topology === 'server_to_server') {
      const source =
        conn.source_asset_id || conn.source_server_id
        || (conn.source_entity_code ? `entity:${conn.source_entity_code}` : null);
      const target =
        conn.destination_asset_id || conn.destination_server_id
        || (conn.destination_entity_code ? `entity:${conn.destination_entity_code}` : null);
      if (source && target) {
        addPath(conn.id, [source, target]);
        links.push({
          ...base,
          id: conn.id,
          source,
          target,
          typicalPorts: computeTypicalPorts(conn.protocol_codes, null, conn.protocol_port_overrides),
        });
      }
      return;
    }

    const servers = Array.from(new Set((conn.server_ids || []).filter(Boolean)));
    addPath(conn.id, servers);
    for (let i = 0; i < servers.length; i += 1) {
      for (let j = i + 1; j < servers.length; j += 1) {
        const source = servers[i];
        const target = servers[j];
        const linkId = `${conn.id}-${source}-${target}`;
        links.push({
          ...base,
          id: linkId,
          source,
          target,
          topology: 'multi_server',
          typicalPorts: computeTypicalPorts(conn.protocol_codes, null, conn.protocol_port_overrides),
        });
      }
    }
  });
  return { links, paths };
}

export default function ConnectionMapPage() {
  const { data: classificationCatalog } = useApplicationClassificationCatalog();
  const businessLabel = (code?: string | null) => classificationCatalog?.businessCriticalityLevels.find((item) => item.code === code)?.label || code || classificationText('Not set');
  const { t } = useTranslation(['it', 'common']);
  const navigate = useNavigate();
  const { labelFor, settings, entityName } = useItOpsEnumOptions();
  const [searchParams, setSearchParams] = useSearchParams();
  const [lifecycles, setLifecycles] = React.useState(() => (addressList(searchParams, 'lifecycles').length ? addressList(searchParams, 'lifecycles') : ['active']));
  const askedEnvironment = searchParams.get('environment')?.trim().toLowerCase();
  const environment = askedEnvironment === 'all' || APPLICATION_ENVIRONMENTS.some((env) => env.value === askedEnvironment) ? askedEnvironment! : 'prod';
  const [focusConnectionId, setFocusConnectionId] = React.useState(() => searchParams.get('focusConnectionId'));
  const [showMultiServer, setShowMultiServer] = React.useState(true);
  const [showLayers, setShowLayers] = React.useState(true);
  const [roleTierEnabled, setRoleTierEnabled] = React.useState(true);
  const [linkLabelMode, setLinkLabelMode] = React.useState<ConnectionLabelMode>('ports');
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null);
  const [selectedLinkId, setSelectedLinkId] = React.useState<string | null>(null);
  const tools = useMapTools();
  // Where the map starts: the servers of the applications chosen, and the servers chosen themselves.
  const [applicationIds, setApplicationIds] = React.useState(() => addressList(searchParams, 'applicationIds'));
  const [serverIds, setServerIds] = React.useState(() => addressList(searchParams, 'rootIds'));
  const [depthLimit, setDepthLimit] = React.useState(() => addressDepth(searchParams, DEPTHS));

  // Query applications with server assignments
  const { data: appsWithAssignments, isLoading: appsLoading } = useInterfaceQuery<AppWithServerAssignments[]>({
    queryKey: ['applications', 'with-server-assignments'],
    queryFn: async ({ signal }) => {
      const res = await api.get<{ items: AppWithServerAssignments[] }>('/applications/with-server-assignments', { signal });
      return res.data.items || [];
    },
  });

  React.useEffect(() => {
    // An application of the address that has no server any more would filter without showing in its field.
    if (appsWithAssignments && applicationIds.some((id) => !appsWithAssignments.some((app) => app.id === id))) {
      setApplicationIds(applicationIds.filter((id) => appsWithAssignments.some((app) => app.id === id)));
    }
  }, [appsWithAssignments, applicationIds]);

  const applicationServers = useInterfaceQuery<string[]>({
    queryKey: ['connection-map-application-servers', environment, applicationIds.slice().sort().join(',')],
    enabled: applicationIds.length > 0,
    queryFn: async ({ signal }) => {
      const environments = environment === 'all' ? APPLICATION_ENVIRONMENTS.map((env) => env.value) : [environment];
      const res = await api.post<{ items: Array<{ id: string }> }>('/app-server-assignments/servers-by-apps', { applicationIds, environments }, { signal });
      return (res.data.items || []).map((server) => server.id);
    },
  });
  const rootNodeIds = React.useMemo(
    () => [...new Set([...serverIds, ...(applicationIds.length > 0 ? applicationServers.data ?? [] : [])])],
    [serverIds, applicationIds, applicationServers.data],
  );
  const hasStart = applicationIds.length > 0 || serverIds.length > 0;

  const map = useInterfaceQuery<ConnectionMapResponse>({
    queryKey: ['connection-map', environment, lifecycles.slice().sort().join(',')],
    queryFn: async ({ signal }) => {
      const response = await api.get<ConnectionMapResponse>('/connections/map', {
        signal,
        params: { environment, lifecycles: lifecycles.join(',') },
      });
      return response.data;
    },
  });
  const { data, isFetching } = map;
  const isLoading = map.isLoading || applicationServers.isLoading;
  const failed = map.isError ? map : applicationServers.isError ? applicationServers : null;

  const { graph: graphData, paths } = React.useMemo<{ graph: GraphData; paths: Map<string, MapPath> }>(() => {
    if (!data) return { graph: EMPTY_GRAPH, paths: new Map() };
    const allNodes = toGraphNodes(data.nodes || []).map((node) => (
      node.kind === 'entity' ? { ...node, name: entityName(node.id.replace(/^entity:/, ''), node.name) } : node
    ));
    const typicalPortsByCode = new Map<string, string>();
    const protocolNames = new Map<string, string>();
    (settings?.connectionTypes || []).forEach((ct) => {
      if (ct.code) protocolNames.set(ct.code, ct.label);
      if (ct.code) typicalPortsByCode.set(ct.code, (ct as any).typicalPorts || (ct as any).typical_ports || '');
    });
    const { links, paths } = buildLinks(data.connections || [], showMultiServer, showLayers, typicalPortsByCode, protocolNames);
    if (links.length === 0) return { graph: EMPTY_GRAPH, paths };
    const nodeIds = new Set<string>();
    links.forEach((l) => {
      const sid = typeof l.source === 'object' ? l.source.id : l.source;
      const tid = typeof l.target === 'object' ? l.target.id : l.target;
      if (sid) nodeIds.add(String(sid));
      if (tid) nodeIds.add(String(tid));
    });
    // A start coming from the address stays on the map even when no link names it, and brings
    // its clusters along (a member without any connection still shows its cluster).
    const drawnNodeIds = new Set(nodeIds);
    const rootSet = new Set(rootNodeIds);
    allNodes.forEach((node) => {
      if (rootSet.has(node.id)) drawnNodeIds.add(node.id);
    });
    (data.clusterMemberships ?? []).forEach((m) => {
      if (rootSet.has(m.server_id)) drawnNodeIds.add(m.cluster_id);
    });
    const nodes = withImplicitMembers(allNodes, drawnNodeIds, data.clusterMemberships ?? []);
    return { graph: { nodes, links }, paths };
  }, [data, showMultiServer, showLayers, settings?.connectionTypes, entityName, rootNodeIds]);

  // Memoize clusterMemberships to avoid triggering graph re-render on every parent render
  const clusterMembershipsRaw = React.useMemo(() => {
    return (data?.clusterMemberships || []).map((m) => ({
      cluster_id: m.cluster_id,
      server_id: m.server_id,
    }));
  }, [data?.clusterMemberships]);

  const nodeOptions = React.useMemo(() => {
    const order: Record<string, number> = { entity: 0, cluster: 1, server: 2 };
    const labelForKind = (k: string) => t(`it:pages.connectionMap.nodeGroups.${k === 'entity' || k === 'cluster' ? k : 'server'}`);
    return graphData.nodes
      .map((n) => ({
        id: n.id,
        name: n.name,
        kind: n.kind,
        label: n.name,
        group: labelForKind(n.kind),
      }))
      .sort((a, b) => {
        const oa = order[a.kind] ?? 99;
        const ob = order[b.kind] ?? 99;
        if (oa !== ob) return oa - ob;
        return a.name.localeCompare(b.name);
      });
  }, [graphData.nodes, t]);

  React.useEffect(() => {
    // The map has not answered yet: its empty node list would drop the starts of the address.
    if (!data) return;
    const valid = serverIds.filter((id) => graphData.nodes.some((n) => n.id === id));
    if (valid.length !== serverIds.length) setServerIds(valid);
  }, [data, graphData.nodes, serverIds]);

  React.useEffect(() => {
    if (!hasStart && depthLimit !== 'all') setDepthLimit('all');
  }, [hasStart, depthLimit]);

  // A start opens the map on what it connects to. Another depth stays as chosen.
  const startAt = () => { if (depthLimit === 'all') setDepthLimit(1); };

  const filteredGraph = React.useMemo<GraphData>(() => {
    if (!hasStart || depthLimit === 'all') return graphData;
    const limit = Number(depthLimit);
    const kinds = new Map(graphData.nodes.map((node) => [node.id, node.kind]));
    // A member taken as a start brings the connections of its clusters: the cluster becomes a
    // start at depth 0, so its counterparts are at depth 1, as if they were neighbours of the member.
    const starts = new Set(rootNodeIds.filter((id) => kinds.has(id)));
    clusterMembershipsRaw.forEach((m) => { if (starts.has(m.server_id)) starts.add(m.cluster_id); });
    // At depth 0, the entities the starts connect to stay: they are ends no server field offers for an application.
    if (limit === 0) {
      const chosen = new Set(starts);
      paths.forEach(({ ends }) => {
        if ([...ends].some((id) => chosen.has(id))) ends.forEach((id) => { if (kinds.get(id) === 'entity') starts.add(id); });
      });
    }
    const shown = pathsWithinDepth(paths, [...starts], limit);
    // A drawn cluster shows its members, even outside the depth. They bring no link of their own.
    clusterMembershipsRaw.forEach((m) => { if (shown.nodes.has(m.cluster_id)) shown.nodes.add(m.server_id); });
    return {
      nodes: graphData.nodes.filter((node) => shown.nodes.has(node.id)),
      links: graphData.links.filter((link) => link.paths?.some((path) => shown.paths.has(path))),
    };
  }, [graphData, paths, rootNodeIds, hasStart, depthLimit, clusterMembershipsRaw]);

  // Filter cluster memberships to only include those where both cluster and member are in the filtered graph
  const clusterMemberships = React.useMemo(() => {
    const nodeIds = new Set(filteredGraph.nodes.map((n) => n.id));
    return clusterMembershipsRaw.filter(
      (m) => nodeIds.has(m.cluster_id) && nodeIds.has(m.server_id),
    );
  }, [filteredGraph.nodes, clusterMembershipsRaw]);

  // The options and the panel keep the unfolded graph: a folded member stays selectable as a start.
  const foldedGraph = React.useMemo(() => foldMembers(
    filteredGraph,
    clusterMemberships,
    rootNodeIds,
    (count) => t('pages.connectionMap.hiddenMembers', { count }),
  ), [filteredGraph, clusterMemberships, rootNodeIds, t]);

  React.useEffect(() => {
    if (data && selectedNodeId && !filteredGraph.nodes.some((n) => n.id === selectedNodeId)) {
      setSelectedNodeId(null);
    }
  }, [data, filteredGraph.nodes, selectedNodeId]);

  React.useEffect(() => {
    if (data && selectedLinkId && !filteredGraph.links.some((l) => l.id === selectedLinkId)) {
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

  const assetId = selectedNode?.kind === 'server' || selectedNode?.kind === 'cluster' ? selectedNode.id : null;
  const summary = useInterfaceQuery({
    queryKey: ['connection-map-summary', assetId],
    enabled: !!assetId,
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) => (await api.get<ServerMapSummary>(`/assets/${assetId}/map-summary`, { signal })).data,
  });

  // The connection an address names, by its id or its reference.
  const focusMatch = focusConnectionId
    ? filteredGraph.links.find((link) => link.connectionDbId === focusConnectionId || link.connectionReference === focusConnectionId.toUpperCase()) : undefined;
  const settled = !isLoading && !isFetching && !failed && !!data;
  React.useEffect(() => {
    if (!settled || !focusMatch) return;
    setSelectedLinkId(focusMatch.id);
    setSelectedNodeId(null);
    setFocusConnectionId(null);
  }, [settled, focusMatch]);
  const missingFocus = settled && !!focusConnectionId && !focusMatch;
  const focus = useInterfaceQuery({
    queryKey: ['connection-map-focus', focusConnectionId],
    enabled: missingFocus,
    queryFn: async ({ signal }) => (await api.get<{ connection_reference: string }>(`/connections/${encodeURIComponent(focusConnectionId!)}`, { signal })).data,
    retry: false,
    gcTime: 0,
  });

  // The address keeps what the map shows, for a reload or a shared link.
  const shownConnection = selectedLink ? selectedLink.connectionReference || selectedLink.connectionDbId : undefined;
  React.useEffect(() => {
    if (focusConnectionId) return;
    const next = withAddress(searchParams, {
      applicationIds: applicationIds.join(','),
      rootIds: serverIds.join(','),
      depth: hasStart && depthLimit !== 'all' ? String(depthLimit) : undefined,
      focusConnectionId: shownConnection,
    });
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true });
  }, [focusConnectionId, applicationIds, serverIds, hasStart, depthLimit, shownConnection, searchParams, setSearchParams]);

  // The points of the selected connection, from one end to the other.
  const selectedPoints = React.useMemo(() => {
    const names = new Map(graphData.nodes.map((node) => [node.id, node.name]));
    return (selectedLink?.paths ?? []).flatMap((path) => paths.get(path)?.nodes ?? []).map((id) => names.get(id) ?? id);
  }, [graphData.nodes, paths, selectedLink]);

  const clearSelection = () => {
    setSelectedNodeId(null);
    setSelectedLinkId(null);
  };

  const settingsBar = (
    <MapSettingsBar
      filters={<>
        <MapSelect
          label={t('components.interfaceSelection.environment')}
          width={120}
          value={environment}
          options={[
            { value: 'all', label: t('components.interfaceSelection.allEnvironments') },
            ...APPLICATION_ENVIRONMENTS.map((env) => ({ value: env.value as string, label: t(env.labelKey) })),
          ]}
          onChange={(value) => setSearchParams(withAddress(searchParams, { environment: value }), { replace: true })}
        />
        <MapLifecycleField
          value={lifecycles}
          onChange={(codes) => {
            setLifecycles(codes);
            setSearchParams(withAddress(searchParams, { lifecycles: codes.join(',') }), { replace: true });
          }}
        />
        <ReportFilter label={t('pages.maps.applications')} width={210} fixedWidth>
          <MultiChoiceField
            size="small"
            options={(appsWithAssignments ?? []).filter((app) => environment === 'all' || app.environments.includes(environment))}
            loading={appsLoading}
            getOptionLabel={(app) => app.name}
            getOptionKey={(app) => app.id}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            value={(appsWithAssignments ?? []).filter((app) => applicationIds.includes(app.id))}
            onChange={(chosen) => {
              setApplicationIds(chosen.map((app) => app.id));
              if (chosen.length > 0) startAt();
            }}
            renderOption={(app) => (
              <div>
                <div>{app.name}</div>
                <Box sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>
                  {labelFor('lifecycleStatus', app.lifecycle)} · {app.environments.slice().sort(compareEnvironments).map((env) => environmentLabel(t, env)).join(', ')}
                </Box>
              </div>
            )}
            ariaLabel={t('pages.maps.applications')}
            allLabel={t('pages.maps.allApplications')}
          />
        </ReportFilter>
        <MapSettingsGroup>
          <ReportFilter label={t('pages.connectionMap.servers')} width={210} fixedWidth>
            <MultiChoiceField
              size="small"
              windowed
              options={nodeOptions}
              groupBy={(opt) => opt.group}
              getOptionLabel={(opt) => opt.label}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              value={nodeOptions.filter((opt) => serverIds.includes(opt.id))}
              onChange={(chosen) => {
                setServerIds(chosen.map((opt) => opt.id));
                if (chosen.length > 0) startAt();
              }}
              ariaLabel={t('pages.connectionMap.servers')}
              allLabel={applicationIds.length > 0 ? t('pages.connectionMap.applicationServers') : t('pages.connectionMap.allServers')}
            />
          </ReportFilter>
          <MapDepthField value={depthLimit} choices={DEPTHS} onChange={setDepthLimit} needs={hasStart ? null : t('pages.connectionMap.depthNeedsStart')} />
        </MapSettingsGroup>
      </>}
      drawing={<>
        <MapSelect<ConnectionLabelMode>
          label={t('pages.maps.linkLabel')}
          width={130}
          value={linkLabelMode}
          options={[
            { value: 'ports', label: t('pages.connectionMap.ports') },
            { value: 'reference', label: t('pages.interfaces.columns.reference') },
            { value: 'name', label: t('common.name') },
          ]}
          onChange={setLinkLabelMode}
        />
        <MapSwitch label={t('pages.connectionMap.showMultiServer')} checked={showMultiServer} onChange={setShowMultiServer} />
        <MapSwitch
          label={t('pages.connectionMap.showLayers')}
          checked={showLayers}
          onChange={(checked) => {
            setShowLayers(checked);
            // The same connection has other links in the other view: it stays chosen.
            if (shownConnection) setFocusConnectionId(shownConnection);
          }}
        />
        <MapSwitch label={t('pages.connectionMap.roleBased')} checked={roleTierEnabled} onChange={setRoleTierEnabled} />
      </>}
    />
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <PageHeader
        title={t('pages.connectionMap.title')}
        actions={isFetching && <Typography variant="caption" color="text.disabled">{t('pages.maps.updating')}</Typography>}
      />
      {settingsBar}
      {isLoading && <MapLoading>{t('pages.connectionMap.building')}</MapLoading>}
      {!isLoading && failed && (
        <Alert
          severity="error"
          action={<Button color="inherit" size="small" onClick={() => failed.refetch()}>{t('common:buttons.retry')}</Button>}
          sx={{ mb: 2 }}
        >
          {failed.error instanceof Error ? failed.error.message : t('pages.connectionMap.loadFailed')}
        </Alert>
      )}
      {missingFocus && !focus.isFetching && (
        <Alert severity="info" sx={{ mb: 2 }} action={focus.data?.connection_reference ? (
          <Button size="small" color="inherit" onClick={() => navigate(`/it/connections/${focus.data!.connection_reference}/overview`)}>
            {t('pages.connectionMap.openConnection')}
          </Button>
        ) : undefined}>
          {focus.data?.connection_reference ? t('pages.maps.filtered', { ref: focus.data.connection_reference }) : t('pages.connectionMap.unavailable')}
        </Alert>
      )}
      {!missingFocus && !isLoading && !failed && filteredGraph.nodes.length === 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {t('pages.connectionMap.empty')}
        </Alert>
      )}
      {!isLoading && !failed && filteredGraph.nodes.length > 0 && (
        <MapFrame
          tools={tools}
          graph={(view) => (
            <ConnectionMapGraph
              {...view}
              nodes={foldedGraph.nodes}
              links={filteredGraph.links}
              clusterMemberships={foldedGraph.memberships}
              selectedNodeId={selectedNodeId}
              selectedLinkId={selectedLinkId}
              roleTierEnabled={roleTierEnabled}
              linkLabelMode={linkLabelMode}
              onSelectNode={(id) => {
                setSelectedNodeId(id);
                setSelectedLinkId(null);
                setFocusConnectionId(null);
              }}
              onSelectLink={(id) => {
                setSelectedLinkId(id);
                setSelectedNodeId(null);
                // A clicked link replaces the connection the address asked for, found or not.
                setFocusConnectionId(null);
              }}
              onClearSelection={clearSelection}
            />
          )}
          panel={(selectedNode || selectedLink) && {
            title: selectedNode ? t('pages.connectionMap.nodeDetails') : t('pages.connectionMap.connectionDetails'),
            onClose: clearSelection,
            content: <>
              {selectedNode && (
                <Stack spacing={1.25}>
                  <Typography variant="h6">{selectedNode.name}</Typography>
                  {(() => {
                    const kindLabel =
                      labelFor('serverKind', summary?.data?.kind) ||
                      (selectedNode.kind === 'cluster' ? t('pages.connectionMap.cluster') : t('workspace.connection.server'));
                    if (selectedNode.kind !== 'server' && selectedNode.kind !== 'cluster') {
                      return <Typography variant="body2"><strong>{t('pages.connectionMap.type')}</strong> {t('workspace.connection.picker.entity')}</Typography>;
                    }
                    return (
                      <Stack spacing={0.75}>
                        {summary.isLoading && (
                          <Typography variant="body2" color="text.secondary">{t('pages.maps.loadingDetails')}</Typography>
                        )}
                        {summary.isError && (
                          <Typography variant="body2" color="error">{getApiErrorMessage(summary.error, t, t('messages.loadAssetFailed'))}</Typography>
                        )}
                        <Typography variant="body2"><strong>{t('pages.connectionMap.serverType')}</strong> {kindLabel || '—'}</Typography>
                        <Typography variant="body2">
                          <strong>{t('pages.connectionMap.serverLocation')}</strong>{' '}
                          {summary?.data?.location_reference && summary?.data?.location_name
                            ? `${summary.data.location_reference} · ${summary.data.location_name}`
                            : summary?.data?.location_reference || summary?.data?.location_name || '—'}
                        </Typography>
                        <Typography variant="body2">
                          <strong>{t('pages.connectionMap.operatingSystem')}</strong>{' '}
                          {summary?.data?.operating_system || '—'}
                        </Typography>
                        <Typography variant="body2">
                          <strong>{t('pages.connectionMap.networkSegment')}</strong>{' '}
                          {summary?.data?.network_segment
                            ? labelFor('networkSegment', summary.data.network_segment) || summary.data.network_segment
                            : '—'}
                        </Typography>
                        <Typography variant="body2">
                          <strong>{t('pages.connectionMap.ipAddress')}</strong> {summaryIpText(summary?.data?.ip_addresses) || '—'}
                        </Typography>
                        <Typography variant="body2">
                          <strong>{t('pages.connectionMap.clusterLine')}</strong>{' '}
                          {(summary?.data?.clusters?.length ?? 0) > 0
                            ? <ViaAssetNames assets={summary?.data?.clusters ?? []} />
                            : '—'}
                        </Typography>
                        <Box sx={{ mt: 0.75 }}>
                          <Typography variant="body2"><strong>{t('pages.connectionMap.assignedApplications')}</strong></Typography>
                          {!summary.data ? null : !summary.data.assigned_applications_withheld && summary.data.assigned_applications?.length ? (
                            <Stack spacing={0.6} sx={{ mt: 0.5 }}>
                              {(() => {
                                const grouped = summary.data.assigned_applications.reduce<Record<string, typeof summary.data.assigned_applications>>(
                                  (acc, app) => {
                                    const list = acc[app.environment] || [];
                                    list.push(app);
                                    acc[app.environment] = list;
                                    return acc;
                                  },
                                  {},
                                );
                                return Object.keys(grouped)
                                  .sort(compareEnvironments)
                                  .map((env) => (
                                    <Box key={env}>
                                      <Typography variant="caption" color="text.secondary">
                                        {environmentLabel(t, env)}
                                      </Typography>
                                      <Stack spacing={0.25} sx={{ mt: 0.25 }}>
                                        {grouped[env]
                                          .slice()
                                          .sort((a, b) => a.name.localeCompare(b.name))
                                          .map((app) => (
                                            <Box key={`${app.id}-${app.environment}-${app.app_instance_id ?? ''}`} sx={{ display: 'flex', alignItems: 'baseline', gap: '6px', minWidth: 0 }}>
                                              <Button
                                                variant="text"
                                                size="small"
                                                onClick={() => navigate(`/it/applications/${app.reference || app.id}/overview`)}
                                                sx={{ justifyContent: 'flex-start', textAlign: 'left', px: 0, minWidth: 0 }}
                                              >
                                                {app.name}
                                              </Button>
                                              {app.deployment && deploymentLabelNamesMore(app.deployment) && (
                                                <Box component="span" sx={(muiTheme) => ({ fontSize: 12, color: muiTheme.palette.kanap.text.tertiary })}>
                                                  <DeploymentLabel deployment={{ environment: app.environment, ...app.deployment }} />
                                                </Box>
                                              )}
                                              {app.inherited && (app.via_clusters?.length ?? 0) > 0 && (
                                                <Box component="span" sx={(muiTheme) => ({ fontSize: 12, color: muiTheme.palette.kanap.text.tertiary })}>
                                                  {t('components.clusterAssignment.via')} <ViaAssetNames assets={app.via_clusters ?? []} />
                                                </Box>
                                              )}
                                            </Box>
                                          ))}
                                      </Stack>
                                    </Box>
                                  ));
                              })()}
                            </Stack>
                          ) : (
                            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                              {summary.data.assigned_applications_withheld ? t('workspace.technology.applications.noAccess') : t('pages.connectionMap.noApplications')}
                            </Typography>
                          )}
                        </Box>
                        <Box sx={{ mt: 1 }}>
                          <Button
                            variant="contained"
                            size="small"
                            onClick={() => {
                              // The cluster sections stand at the top of the Operations tab.
                              navigate(`/it/assets/${summary?.data?.asset_reference || selectedNode.id}/${selectedNode.kind === 'cluster' ? 'operations' : 'overview'}`);
                            }}
                          >
                            {selectedNode.kind === 'cluster' ? t('pages.connectionMap.viewCluster') : t('pages.connectionMap.openServer')}
                          </Button>
                        </Box>
                      </Stack>
                    );
                  })()}
                </Stack>
              )}

              {selectedLink && (
                <Stack spacing={1.25}>
                  <Stack spacing={0.25}>
                    <Typography variant="h6">{selectedLink.name || selectedLink.connectionReference}</Typography>
                    {selectedLink.connectionReference && selectedLink.name && (
                      <Typography variant="body2" color="text.secondary" sx={{ fontFamily: "'JetBrains Mono Variable', monospace" }}>
                        {selectedLink.connectionReference}
                      </Typography>
                    )}
                  </Stack>
                  <Typography variant="body2">{selectedPoints.join(selectedLink.topology === 'multi_server' ? ' ↔ ' : ' → ')}</Typography>

                  <Stack spacing={0.5}>
                    <Typography variant="body2"><strong>{t('pages.connectionMap.purpose')}</strong> {selectedLink.purpose || '—'}</Typography>
                    <Typography variant="body2"><strong>{t('pages.maps.protocolsLabel')}</strong> {selectedLink.protocolLabels.join(', ') || '—'}</Typography>
                    <Typography variant="body2"><strong>{t('pages.connectionMap.typicalPorts')}</strong> {selectedLink.typicalPorts || '—'}</Typography>
                    <Typography variant="body2"><strong>{t('pages.maps.criticalityLabel')}</strong> {businessLabel(selectedLink.criticality)}</Typography>
                  </Stack>

                  <Typography variant="body2"><strong>{t('pages.connectionMap.topology')}</strong> {selectedLink.topology === 'multi_server' ? t('enums.topology.multiServer') : t('enums.topology.serverToServer')}</Typography>

                  <Box sx={{ mt: 0.5 }}>
                    <Button
                      variant="contained"
                      size="small"
                      onClick={() => {
                        const connectionId = selectedLink.connectionDbId || data?.connections.find((c) => c.connection_reference === selectedLink.connectionReference)?.id;
                        const routeId = selectedLink.connectionReference || connectionId;
                        if (routeId) navigate(`/it/connections/${routeId}/overview`);
                      }}
                    >
                      {t('pages.connectionMap.openConnection')}
                    </Button>
                  </Box>

                  <Box sx={{ mt: 0.5 }}>
                    <Typography variant="subtitle2">{t('pages.connections.columns.linkedInterfaces')}</Typography>
                    {selectedLink.connectionDbId ? (
                      <ConnectionMapInterfaceLinks connectionId={selectedLink.connectionDbId} />
                    ) : (
                      <Typography variant="body2" color="text.secondary">
                        {t('pages.connectionMap.noLinked')}
                      </Typography>
                    )}
                  </Box>
                </Stack>
              )}
            </>,
          }}
        />
      )}
    </Box>
  );
}
