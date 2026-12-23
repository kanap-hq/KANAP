import { useCallback, useMemo } from 'react';
import * as d3 from 'd3';
import { cyan } from '@mui/material/colors';
import type { Theme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import MapGraph, { mapTokens, type MapModel, type MapSelectionProps, type MapViewProps, type PlacedNode } from '../../../components/map-graph/MapGraph';
import { environmentLabel } from '../../../utils/applicationEnvironments';
import { getDotColor } from '../../../utils/statusColors';

export type ConnectionMapNode = {
  id: string;
  name: string;
  kind: 'server' | 'cluster' | 'entity';
  isCluster?: boolean;
  environment: string | null;
  networkSegment: string | null;
  hostingCategory: 'on_prem' | 'cloud' | null;
  graphTier?: string | null;
  implicitMember?: boolean;
  hiddenMembers?: number;
  hiddenMembersLabel?: string;
  x?: number;
  y?: number;
  fx?: number | null;
  fy?: number | null;
};

/** One segment of a connection: between two ends, two hops, or two servers of a multi-server connection. */
export type ConnectionMapLink = {
  id: string;
  connectionDbId?: string;
  connectionReference: string;
  name: string;
  purpose?: string | null;
  typicalPorts?: string;
  source: string | ConnectionMapNode;
  target: string | ConnectionMapNode;
  lifecycle: string;
  criticality: string;
  dataClass: string;
  containsPii: boolean;
  topology: 'server_to_server' | 'multi_server';
  protocolLabels: string[];
  /** Its connection: the segments of a connection are chosen together. */
  paths?: string[];
};

export type ClusterMembership = {
  cluster_id: string;
  server_id: string;
};

/** What the labels of the links show: the ports, the business reference of the connection, or its name. */
export type ConnectionLabelMode = 'ports' | 'reference' | 'name';

/** The chosen field first; a connection without ports, or without a name, shows its reference. */
export function resolveConnectionLabel(link: ConnectionMapLink, mode: ConnectionLabelMode): string {
  const chosen = mode === 'ports' ? link.typicalPorts : mode === 'name' ? link.name : link.connectionReference;
  return [chosen, link.connectionReference, link.name].map((value) => value?.trim()).find(Boolean) ?? '';
}

const EMPTY_MEMBERSHIPS: ClusterMembership[] = [];
const LABEL_MODES: ConnectionLabelMode[] = ['ports', 'reference', 'name'];
const SERVER_WIDTH = 150;
const SERVER_HEIGHT = 48;
const BOXES = {
  server: { width: SERVER_WIDTH, height: SERVER_HEIGHT, radius: 10 },
  cluster: { width: SERVER_WIDTH, height: SERVER_HEIGHT, radius: 14 },
  entity: { width: 130, height: 40, radius: 20 },
};
const TIER_Y_FRACTIONS: Record<string, number> = {
  top: 0.1,
  upper: 0.3,
  center: 0.5,
  lower: 0.7,
  bottom: 0.9,
};

/** Keeps the members of a cluster in a row under it. */
function forceClusterGroup(clusterMemberships: ClusterMembership[], nodeById: Map<string, PlacedNode<ConnectionMapNode>>, strength = 0.8) {
  // Build mapping: serverId -> clusterId
  const serverToCluster = new Map<string, string>();
  const clusterToServers = new Map<string, string[]>();

  for (const m of clusterMemberships) {
    serverToCluster.set(m.server_id, m.cluster_id);
    const members = clusterToServers.get(m.cluster_id) || [];
    members.push(m.server_id);
    clusterToServers.set(m.cluster_id, members);
  }

  return function force(alpha: number) {
    // For each member server, apply force toward its cluster
    for (const [serverId, clusterId] of serverToCluster) {
      const serverNode = nodeById.get(serverId);
      const clusterNode = nodeById.get(clusterId);
      if (!serverNode || !clusterNode) continue;

      // Calculate force toward cluster (but offset below it)
      const members = clusterToServers.get(clusterId) || [];
      const memberIndex = members.indexOf(serverId);
      const memberCount = members.length;

      // Target position: below cluster, spread horizontally
      const spacing = SERVER_WIDTH + 20;
      const totalWidth = (memberCount - 1) * spacing;
      const offsetX = memberIndex * spacing - totalWidth / 2;
      const offsetY = SERVER_HEIGHT + 40; // Below the cluster

      const targetX = clusterNode.x + offsetX;
      const targetY = clusterNode.y + offsetY;

      // Apply strong force toward target position
      serverNode.vx += (targetX - serverNode.x) * strength * alpha;
      serverNode.vy += (targetY - serverNode.y) * strength * alpha;
    }

    // For each cluster, apply force to stay above member centroid
    for (const [clusterId, members] of clusterToServers) {
      const clusterNode = nodeById.get(clusterId);
      if (!clusterNode || members.length === 0) continue;

      // Calculate centroid of members
      let sumX = 0;
      let sumY = 0;
      let count = 0;
      for (const serverId of members) {
        const serverNode = nodeById.get(serverId);
        if (serverNode) {
          sumX += serverNode.x;
          sumY += serverNode.y;
          count += 1;
        }
      }
      if (count === 0) continue;

      const centroidX = sumX / count;
      const centroidY = sumY / count;

      // Cluster should be above the centroid
      const targetX = centroidX;
      const targetY = centroidY - SERVER_HEIGHT - 40;

      clusterNode.vx += (targetX - clusterNode.x) * strength * 0.8 * alpha;
      clusterNode.vy += (targetY - clusterNode.y) * strength * 0.8 * alpha;
    }
  };
}

/** The fill and the outline of the nodes: the hosting of a server, the kind of the others. */
function nodeColors(theme: Theme) {
  const { mode, background } = theme.palette;
  // Opaque tints keep crossing lines and membership dashes behind the nodes.
  const tint = (color: string) => ({ stroke: color, fill: d3.interpolateRgb(background.paper, color)(0.1) });
  const entity = tint(getDotColor('warning', mode));
  const cloud = tint(getDotColor('info', mode));
  const onPrem = tint(getDotColor('success', mode));
  const group = tint(clusterColor(theme));
  const plain = { stroke: mapTokens(theme).border.strong, fill: background.paper };
  return (node: ConnectionMapNode) => {
    if (node.kind === 'entity') return entity;
    if (node.kind === 'cluster') return node.hostingCategory === 'cloud' ? { ...group, fill: cloud.fill } : group;
    if (node.hostingCategory === 'cloud') return cloud;
    if (node.hostingCategory === 'on_prem') return onPrem;
    return plain;
  };
}

const clusterColor = (theme: Theme) => (theme.palette.mode === 'dark' ? cyan[300] : cyan[700]);

type Props = MapViewProps & MapSelectionProps & {
  nodes: ConnectionMapNode[];
  links: ConnectionMapLink[];
  clusterMemberships?: ClusterMembership[];
  roleTierEnabled?: boolean;
  linkLabelMode?: ConnectionLabelMode;
};

/** The connections between servers, clusters and entities, coloured by hosting. */
export default function ConnectionMapGraph({
  clusterMemberships = EMPTY_MEMBERSHIPS, roleTierEnabled = true, linkLabelMode = 'ports', ...props
}: Props) {
  const { t } = useTranslation(['it', 'common']);
  const labelOf = useCallback((link: ConnectionMapLink) => resolveConnectionLabel(link, linkLabelMode), [linkLabelMode]);
  const model = useMemo<MapModel<ConnectionMapNode, ConnectionMapLink>>(() => ({
    fileName: 'connection-map',
    box: (node) => BOXES[node.kind],
    room: (node) => BOXES[node.kind].width / 2 + 11,
    labels: (link) => LABEL_MODES.map((mode) => resolveConnectionLabel(link, mode)),
    linkTitle: (link) => [...new Set([link.connectionReference, link.name].filter(Boolean))].join(' · '),
    nodeTitle: (node) => node.hiddenMembersLabel,
    bothWays: (link) => link.topology === 'multi_server',
    forces: (simulation, { height }) => {
      const placed = simulation.nodes();
      if (clusterMemberships.length > 0) {
        simulation.force('clusterGroup', forceClusterGroup(clusterMemberships, new Map(placed.map((node) => [node.id, node]))));
      }
      if (roleTierEnabled) {
        simulation.force('roleTier', (alpha: number) => {
          for (const node of placed) {
            const targetY = height * (TIER_Y_FRACTIONS[node.graphTier || 'center'] ?? 0.5);
            node.vy += (targetY - node.y) * 0.4 * alpha;
          }
        });
      }
    },
    underlay: (layer, nodeById) => {
      const lines = layer.attr('class', 'cluster-memberships')
        .selectAll('line')
        .data(clusterMemberships.filter((membership) => nodeById.has(membership.cluster_id) && nodeById.has(membership.server_id)))
        .enter().append('line')
        .attr('stroke-width', 1.5)
        .attr('stroke-dasharray', '4 4')
        .attr('opacity', 0.4)
        .style('pointer-events', 'none');
      return {
        place: () => {
          lines
            .attr('x1', (d) => nodeById.get(d.cluster_id)!.x)
            .attr('y1', (d) => nodeById.get(d.cluster_id)!.y)
            .attr('x2', (d) => nodeById.get(d.server_id)!.x)
            .attr('y2', (d) => nodeById.get(d.server_id)!.y);
        },
        paint: (theme) => { lines.attr('stroke', clusterColor(theme)); },
      };
    },
    drawNodes: (node) => {
      node.append('rect')
        .attr('class', 'node-shape')
        .attr('width', (d) => BOXES[d.kind].width)
        .attr('height', (d) => BOXES[d.kind].height)
        .attr('x', (d) => -BOXES[d.kind].width / 2)
        .attr('y', (d) => -BOXES[d.kind].height / 2)
        .attr('rx', (d) => BOXES[d.kind].radius)
        .attr('ry', (d) => BOXES[d.kind].radius)
        .attr('stroke-dasharray', (d) => (d.kind === 'cluster' ? '6 3' : null))
        .style('filter', (d) => (d.kind === 'entity' ? null : 'drop-shadow(0px 2px 4px rgba(0,0,0,0.1))'));
      // Nothing to say under the name leaves it in the middle.
      const detail = (d: ConnectionMapNode) => [environmentLabel(t, d.environment), d.hiddenMembers ? `+${d.hiddenMembers}` : ''].filter(Boolean).join(' · ');
      node.append('text')
        .attr('class', 'node-name')
        .text((d) => d.name)
        .attr('text-anchor', 'middle')
        .attr('dy', (d) => (detail(d) ? '-0.2em' : '0.35em'))
        .attr('font-size', '14px')
        .attr('font-weight', 500);
      node.append('text')
        .attr('class', 'node-count')
        .text(detail)
        .attr('text-anchor', 'middle')
        .attr('dy', '1.2em')
        .attr('font-size', '12px');
    },
    paintNodes: (node, theme, isSelected) => {
      const colors = nodeColors(theme);
      const { text } = mapTokens(theme);
      node.select('rect')
        .attr('fill', (d) => colors(d).fill)
        .attr('stroke', (d) => (isSelected(d) ? theme.palette.primary.main : colors(d).stroke))
        .attr('stroke-width', (d) => (isSelected(d) ? 3 : d.kind === 'cluster' ? 2.2 : 1.5));
      node.selectAll('text.node-name').attr('fill', text.primary);
      node.selectAll('text.node-count').attr('fill', text.secondary);
    },
  }), [clusterMemberships, roleTierEnabled, t]);
  return <MapGraph {...props} model={model} labelOf={labelOf} />;
}
