import { useCallback, useMemo } from 'react';
import type { Theme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import MapGraph, { mapTokens, type MapModel, type MapSelectionProps, type MapViewProps } from '../../../components/map-graph/MapGraph';
import { getDotColor, getPillBg } from '../../../utils/statusColors';

export type MapGraphNode = {
  id: string;
  name: string;
  lifecycle: string;
  criticality: string;
  externalFacing: boolean;
  isMiddleware: boolean;
  totalInterfaces: number;
  inDegree: number;
  outDegree: number;
  /** A deployment's node: what designates the deployment, written under the application in place of the count. */
  detail?: string | null;
  /** A deployment's node: its application, for its summary and its page. */
  applicationId?: string;
  x?: number;
  y?: number;
  fx?: number | null;
  fy?: number | null;
};

export type MapGraphLink = {
  instanceIds?: string[];
  bindingIds?: string[];
  id: string;
  interfaceDbId: string;
  /** Interface code (`interface_id`): blank or missing on many interfaces. */
  interfaceCode?: string | null;
  /** Business reference of the interface (`interface_reference`). */
  interfaceReference?: string | null;
  /** Name of the interface (`name`). */
  interfaceName?: string | null;
  source: string | MapGraphNode;
  target: string | MapGraphNode;
  lifecycle: string;
  criticality: string;
  containsPii: boolean;
  hasMiddleware: boolean;
  integrationRouteType: string;
  bindingsCount: number;
  /** A label that does not follow the label choice (a shared configuration and its number of usages). */
  fixedLabel?: string | null;
  /** The declared paths it carries, in the view by deployment. */
  paths?: string[];
  /** Written after the label: the leg, the environments crossed, a usage outside its instance's environment. */
  labelDetail?: string | null;
};

/** What the labels of the links show: the interface code, its business reference, or its name. */
export type LinkLabelMode = 'code' | 'reference' | 'name';

/**
 * Label of a link: the chosen field first, then the reference, the code and the name for a
 * value that is empty or blank. An interface UUID is never a label: it says nothing to the
 * person, and the choice exists to show what does.
 */
export function resolveLinkLabel(link: MapGraphLink, mode: LinkLabelMode): string {
  const chosen = mode === 'code' ? link.interfaceCode : mode === 'reference' ? link.interfaceReference : link.interfaceName;
  const label = [link.fixedLabel, chosen, link.interfaceReference, link.interfaceCode, link.interfaceName]
    .map((value) => (typeof value === 'string' ? value.trim() : '')).find(Boolean) ?? '';
  return [label, link.labelDetail?.trim()].filter(Boolean).join(' · ');
}

const LABEL_MODES: LinkLabelMode[] = ['code', 'reference', 'name'];
const NODE_WIDTH = 160;
const NODE_HEIGHT = 50;
const NODE_RADIUS = 8;

/** A middleware grows with the interfaces it carries, up to twice its size. */
const middlewareSize = (node: MapGraphNode) => 40 + Math.min(40, (node.totalInterfaces || 0) * 2);

// A linear route can fold back over itself when the simulation starts in a spiral.
// Seed its nodes in route order, leaving the force and drag behaviour unchanged.
function seedRelayPath(nodes: MapGraphNode[], links: { source: MapGraphNode; target: MapGraphNode; distance: number }[]) {
  if (links.length !== nodes.length - 1 || !nodes.some(node => node.isMiddleware)) return;
  const next = new Map(links.map(link => [link.source, link]));
  const targets = new Set(links.map(link => link.target));
  if (next.size !== links.length || targets.size !== links.length) return;
  const path: MapGraphNode[] = [];
  let node = nodes.find(candidate => !targets.has(candidate));
  while (node) {
    path.push(node);
    node = next.get(node)?.target;
  }
  if (path.length !== nodes.length) return;
  let x = 0;
  for (const step of path) {
    Object.assign(step, { x, y: 0 });
    x += next.get(step)?.distance ?? 0;
  }
}

function resolvePalette(theme: Theme) {
  const mode = theme.palette.mode === 'dark' ? 'dark' : 'light';
  const kanap = mapTokens(theme);
  return {
    paper: theme.palette.background.paper,
    nodeStroke: kanap.border.strong,
    selectedStroke: theme.palette.primary.main,
    nodeText: kanap.text.primary,
    countText: kanap.text.tertiary,
    mwFill: getPillBg('success', mode),
    mwStroke: getDotColor('success', mode),
    mwText: getDotColor('success', mode),
  };
}

type Props = MapViewProps & MapSelectionProps & {
  nodes: MapGraphNode[];
  links: MapGraphLink[];
  linkLabelMode?: LinkLabelMode;
};

/** The interfaces between applications: rectangles, and a diamond per middleware. */
export default function InterfaceMapGraph({ linkLabelMode = 'code', ...props }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const labelOf = useCallback((link: MapGraphLink) => resolveLinkLabel(link, linkLabelMode), [linkLabelMode]);
  const model = useMemo<MapModel<MapGraphNode, MapGraphLink>>(() => ({
    fileName: 'interface-map',
    box: (node) => {
      if (!node.isMiddleware) return { width: NODE_WIDTH, height: NODE_HEIGHT, radius: NODE_RADIUS };
      const size = middlewareSize(node);
      return { width: size, height: size, radius: 0, diamond: true };
    },
    room: (node) => (node.isMiddleware ? middlewareSize(node) : NODE_WIDTH),
    labels: (link) => LABEL_MODES.map((mode) => resolveLinkLabel(link, mode)),
    linkTitle: (link) => resolveLinkLabel(link, 'name'),
    seed: seedRelayPath,
    drawNodes: (node) => {
      const applications = node.filter((d) => !d.isMiddleware);
      const middleware = node.filter((d) => d.isMiddleware);
      applications.append('rect')
        .attr('width', NODE_WIDTH)
        .attr('height', NODE_HEIGHT)
        .attr('x', -NODE_WIDTH / 2)
        .attr('y', -NODE_HEIGHT / 2)
        .attr('rx', NODE_RADIUS)
        .attr('ry', NODE_RADIUS)
        .style('filter', 'drop-shadow(0px 2px 4px rgba(0,0,0,0.1))');
      middleware.append('rect')
        .attr('width', middlewareSize)
        .attr('height', middlewareSize)
        .attr('x', (d) => -middlewareSize(d) / 2)
        .attr('y', (d) => -middlewareSize(d) / 2)
        .attr('transform', 'rotate(45)');
      node.append('text')
        .attr('class', 'node-name')
        .text((d) => d.name)
        .attr('text-anchor', 'middle')
        .attr('dy', (d) => (d.isMiddleware ? '0.3em' : '-0.2em'))
        .attr('font-size', (d) => (d.isMiddleware ? '10px' : '14px'))
        .attr('font-weight', 500);
      applications.append('text')
        .attr('class', 'node-count')
        .text((d) => d.detail ?? t('it:pages.maps.interfaceCount', { count: d.totalInterfaces }))
        .attr('text-anchor', 'middle')
        .attr('dy', '1.2em')
        .attr('font-size', '12px');
      // A middleware deployment says which one under its shape.
      middleware.filter((d) => !!d.detail).append('text')
        .attr('class', 'node-count')
        .text((d) => d.detail ?? '')
        .attr('text-anchor', 'middle')
        .attr('y', (d) => middlewareSize(d) * 0.71 + 12)
        .attr('font-size', '10px');
    },
    paintNodes: (node, theme, isSelected) => {
      const p = resolvePalette(theme);
      node.select('rect')
        .attr('fill', (d) => (d.isMiddleware ? p.mwFill : p.paper))
        .attr('stroke', (d) => (d.isMiddleware ? p.mwStroke : isSelected(d) ? p.selectedStroke : p.nodeStroke))
        .attr('stroke-width', (d) => (isSelected(d) ? 3 : d.isMiddleware ? 2 : 1));
      node.selectAll<SVGTextElement, MapGraphNode>('text.node-name').attr('fill', (d) => (d.isMiddleware ? p.mwText : p.nodeText));
      node.selectAll('text.node-count').attr('fill', p.countText);
    },
  }), [t]);
  return <MapGraph {...props} model={model} labelOf={labelOf} />;
}
