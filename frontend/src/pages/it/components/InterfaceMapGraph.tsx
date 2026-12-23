import { useEffect, useMemo, useRef } from 'react';
import * as d3 from 'd3';
import { Box, useTheme } from '@mui/material';
import type { Theme } from '@mui/material/styles';

import { useTranslation } from 'react-i18next';
import { getDotColor, getPillBg } from '../../../utils/statusColors';
import { resolveKanapPalette } from '../../tasks/theme/taskDetailTokens';
// --- Types ---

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

/** The colors the map paints with, resolved from the theme: one code serves light and dark. */
type MapPalette = {
  background: string;
  paper: string;
  nodeStroke: string;
  selectedStroke: string;
  link: string;
  linkSelected: string;
  label: string;
  halo: string;
  nodeText: string;
  countText: string;
  mwFill: string;
  mwStroke: string;
  mwText: string;
};

function resolveMapPalette(theme: Theme): MapPalette {
  // The app theme carries the resolved kanap palette; a bare MUI theme (a test without a
  // provider) falls back on the same tokens, resolved by mode.
  const mode = theme.palette.mode === 'dark' ? 'dark' : 'light';
  const kanap = theme.palette.kanap ?? resolveKanapPalette(mode);
  return {
    background: theme.palette.background.default,
    paper: theme.palette.background.paper,
    nodeStroke: kanap.border.strong,
    selectedStroke: theme.palette.primary.main,
    link: kanap.text.tertiary,
    linkSelected: kanap.text.primary,
    label: kanap.text.primary,
    halo: theme.palette.background.default,
    nodeText: kanap.text.primary,
    countText: kanap.text.tertiary,
    mwFill: getPillBg('success', mode),
    mwStroke: getDotColor('success', mode),
    mwText: getDotColor('success', mode),
  };
}

export type GraphControlsApi = {
  zoomIn: () => void;
  zoomOut: () => void;
  snapToGrid: (gridSize?: number) => void;
  exportSvg: () => void;
  exportPng: () => void;
};

type Props = {
  nodes: MapGraphNode[];
  links: MapGraphLink[];
  selectedNodeId?: string | null;
  selectedLinkId?: string | null;
  linkLabelMode?: LinkLabelMode;
  frozen?: boolean;
  autoCenter?: boolean;
  onSelectNode?: (nodeId: string | null) => void;
  onSelectLink?: (linkId: string | null) => void;
  onClearSelection?: () => void;
  onRegisterZoomControls?: (api: { zoomIn: () => void; zoomOut: () => void }) => void;
  onRegisterGraphControls?: (api: GraphControlsApi) => void;
};

// --- Constants ---

const NODE_WIDTH = 160;
const NODE_HEIGHT = 50;
const NODE_RADIUS = 8;
const MW_SIZE = 40;

// Leave room for the widest label choice so switching labels never moves the nodes.
function preferredDistance(link: MapGraphLink) {
  const width = Math.max(...(['code', 'name', 'reference'] as const).map(mode => resolveLinkLabel(link, mode).length)) * 6;
  return Math.min(540, Math.max(360, width + 230));
}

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

// Measure each full label once. When the path is too short, keep the beginning
// and the instance/leg suffix at their normal size. The panel shows the full name.
function measureLabel(this: SVGTextElement, d: any) {
  d.label = this.textContent ?? '';
  d.textWidth = this.getComputedTextLength?.() ?? d.label.length * 6;
  d.shown = d.label.length;
  const detail = d.label.indexOf(' · ');
  d.suffix = detail < 0 ? 0 : d.label.length - detail;
  this.setAttribute('aria-label', d.label);
}

type PositionedNode = MapGraphNode & { x: number; y: number; mwSize?: number };

// Intersect a ray from the centre with the actual diamond or rectangle.
function boundary(node: PositionedNode, dx: number, dy: number) {
  if (node.isMiddleware) {
    const ratio = (Math.abs(dx) + Math.abs(dy)) * Math.SQRT2 / (node.mwSize || MW_SIZE);
    return { x: node.x + dx / ratio, y: node.y + dy / ratio };
  }
  // The straight part of each side ends before the rounded corners.
  const w = NODE_WIDTH / 2;
  const h = NODE_HEIGHT / 2;
  const x = Math.abs(dx) / w;
  const y = Math.abs(dy) / h;
  return x > y
    ? { x: node.x + dx / x, y: node.y + Math.sign(dy) * Math.min(Math.abs(dy) / x, h - NODE_RADIUS) }
    : { x: node.x + Math.sign(dx) * Math.min(Math.abs(dx) / y, w - NODE_RADIUS), y: node.y + dy / y };
}

// Only the middle of a parallel path is offset. Its two ends fan back to the nodes,
// even for a bundle wider than both nodes. The label stays on the straight section.
function parallelGeometry(source: PositionedNode, target: PositionedNode, offset: number, distance: number) {
  const ux = (target.x - source.x) / distance;
  const uy = (target.y - source.y) / distance;
  // A manual placement can leave little space. The elbows must stay outside
  // the projected outline, otherwise the arrow points back into its own path.
  const extent = (node: PositionedNode) => node.isMiddleware
    ? Math.max(Math.abs(ux), Math.abs(uy)) * (node.mwSize || MW_SIZE) * Math.SQRT1_2
    : (Math.abs(ux) * NODE_WIDTH + Math.abs(uy) * NODE_HEIGHT) / 2;
  const lead = Math.min(100, distance / 4);
  const left = Math.max(lead, extent(source) + 1);
  const right = Math.max(lead, extent(target) + 1);
  const ax = ux * left - uy * offset;
  const ay = uy * left + ux * offset;
  const bx = -ux * right - uy * offset;
  const by = -uy * right + ux * offset;
  const start = boundary(source, ax, ay);
  const end = boundary(target, bx, by);
  const a = { x: source.x + ax, y: source.y + ay };
  const b = { x: target.x + bx, y: target.y + by };
  return {
    pathD: left + right >= distance
      ? `M${start.x},${start.y} L${end.x},${end.y}`
      : `M${start.x},${start.y} L${a.x},${a.y} L${b.x},${b.y} L${end.x},${end.y}`,
    labelX: (a.x + b.x) / 2,
    labelY: (a.y + b.y) / 2,
    labelWidth: Math.max(0, distance - left - right - 8),
    angleDeg: Math.atan2(uy, ux) * 180 / Math.PI + (ux < 0 ? 180 : 0),
  };
}

// --- Framing ---

const ZOOM_MIN = 0.1;
const ZOOM_MAX = 3;
// Keep the left-hand controls clear of the drawing at any zoom fitted by the map.
const FIT_SIDE_PADDING = 60;
const FIT_VERTICAL_PADDING = 16;

// --- Component ---

export default function InterfaceMapGraph({
  nodes,
  links,
  selectedNodeId,
  selectedLinkId,
  linkLabelMode = 'code',
  frozen = false,
  autoCenter = true,
  onSelectNode,
  onSelectLink,
  onClearSelection,
  onRegisterZoomControls,
  onRegisterGraphControls,
}: Props) {
  const { t, i18n } = useTranslation(['it', 'common']);
  const svgRef = useRef<SVGSVGElement>(null);
  const theme = useTheme();
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  // Only release a zoom applied by automatic centring, never the user's own zoom.
  const frameRef = useRef<{ fitted: d3.ZoomTransform; focus?: d3.ZoomTransform; fit: () => void } | null>(null);
  const simulationRef = useRef<d3.Simulation<any, any> | null>(null);
  const frozenRef = useRef<boolean>(frozen);
  const alphaRef = useRef<number>(0.3);
  const nodesDataRef = useRef<any[]>([]);
  const updatePositionsRef = useRef<(() => void) | null>(null);
  const labelModeRef = useRef<LinkLabelMode>(linkLabelMode);
  const palette = useMemo(() => resolveMapPalette(theme), [theme]);
  const paletteRef = useRef<MapPalette>(palette);
  const selectedRef = useRef<{ nodeId?: string | null; linkId?: string | null }>({
    nodeId: selectedNodeId,
    linkId: selectedLinkId,
  });
  const paintRef = useRef<(() => void) | null>(null);

  // Freeze / unfreeze simulation without rebuilding it
  useEffect(() => {
    frozenRef.current = frozen;
    const sim = simulationRef.current;
    if (!sim) return;
    if (frozen) {
      alphaRef.current = sim.alpha();
      sim.stop();
    } else {
      const nextAlpha = Math.max(alphaRef.current || 0.001, 0.001);
      sim.alpha(nextAlpha).restart();
    }
  }, [frozen]);

  // D3 Simulation + Zoom
  useEffect(() => {
    if (!svgRef.current) return;

    const svgEl = svgRef.current;
    const container = svgEl.parentElement;
    if (!container) return;
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const width = container.clientWidth;
    const height = container.clientHeight;

    // --- Data Preparation ---
    const nodesData: any[] = nodes.map(n => ({ ...n }));
    const linksData = links.map(l => ({ ...l }));
    nodesDataRef.current = nodesData;

    const nodeById = new Map<string, any>();
    nodesData.forEach((n) => {
      nodeById.set(n.id, n);
    });

    // --- Middleware sizing based on connectivity ---
    nodesData.forEach((n) => {
      if (n.isMiddleware) {
        const total = n.totalInterfaces || 0;
        const size = MW_SIZE + Math.min(40, total * 2); // cap growth
        n.mwSize = size;
      }
    });

    // --- Parallel Edge Processing ---
    // Group opposite directions together to separate all paths between a pair of nodes.
    const linkGroups = new Map<string, any[]>();
    linksData.forEach(link => {
      const sourceId = typeof link.source === 'object' ? (link.source as any).id : link.source;
      const targetId = typeof link.target === 'object' ? (link.target as any).id : link.target;
      const aId = sourceId < targetId ? sourceId : targetId;
      const bId = sourceId < targetId ? targetId : sourceId;
      const key = `${aId}-${bId}`;
      (link as any).pairSourceId = aId;
      (link as any).pairTargetId = bId;
      if (!linkGroups.has(key)) linkGroups.set(key, []);
      linkGroups.get(key)!.push(link);
    });

    const springs: any[] = [];
    linkGroups.forEach((group) => {
      // One spring per pair: a busy path should neither pull the nodes closer
      // nor redo the layout work for each of its usages.
      let distance = 0;
      group.forEach((link, index) => {
        distance = Math.max(distance, preferredDistance(link));
        // A common normal keeps opposite directions on distinct paths too.
        const id = typeof link.source === 'object' ? link.source.id : link.source;
        const direction = id === link.pairSourceId ? 1 : -1;
        link.parallelOffset = direction * (index - (group.length - 1) / 2) * 16;
        link.source = nodeById.get(direction === 1 ? link.pairSourceId : link.pairTargetId);
        link.target = nodeById.get(direction === 1 ? link.pairTargetId : link.pairSourceId);
      });
      const { source, target } = group[0];
      springs.push({ source, target, distance });
      const margin = Math.min(120, (group.length - 1) * 8);
      for (const node of [source, target]) node.margin = Math.max(node.margin ?? 0, margin);
    });

    // --- Simulation Setup ---
    // A spring represents both directions. Only use its order for single edges.
    if (linksData.length === springs.length) seedRelayPath(nodesData, springs);
    const simulation = d3.forceSimulation(nodesData)
      .force('link', d3.forceLink(springs).distance((d: any) => d.distance))
      .force('charge', d3.forceManyBody().strength(-800))
      .force('center', d3.forceCenter(width / 2, height / 2))
      // Disconnected groups repel each other indefinitely. Keep them close enough
      // to read at the fitted scale, favouring the wider axis of the map.
      .force('x', d3.forceX(width / 2).strength(0.055))
      .force('y', d3.forceY(height / 2).strength(0.14))
      .force('collide', d3.forceCollide()
        .radius((d: any) => (d.isMiddleware ? (d.mwSize || MW_SIZE) : NODE_WIDTH) + (d.margin ?? 0))
        .iterations(3));
    simulationRef.current = simulation;

    // Settle small maps before measuring them. Bound the work on larger maps by
    // both the number of nodes and the number of links visited in each tick.
    simulation.stop();
    const tickBudget = Math.max(1, Math.min(300, Math.floor(60000 / Math.max(nodesData.length, linksData.length, 1))));
    simulation.tick(tickBudget);

    // --- SVG Structure ---
    const defs = svg.append('defs');

    // Arrowheads: applyPaint below fills them, so the first paint, a rebuild and a theme
    // change all end in the same place.
    const createArrow = (id: string) => {
      defs.append('marker')
        .attr('id', id)
        .attr('viewBox', '0 -5 10 10')
        .attr('refX', 8) // Slightly offset to not touch the line end exactly
        .attr('refY', 0)
        .attr('markerWidth', 6)
        .attr('markerHeight', 6)
        .attr('orient', 'auto')
        .append('path')
        .attr('d', 'M0,-5L10,0L0,5');
    };

    createArrow('arrow-normal');
    createArrow('arrow-selected');

    const g = svg.append('g');

    // --- Zoom Behavior ---
    const zoomed = (event: any) => {
      g.attr('transform', event.transform);
    };

    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([ZOOM_MIN, ZOOM_MAX])
      .on('zoom', zoomed);

    svg.call(zoom as any);
    zoomRef.current = zoom;

    if (onRegisterZoomControls) {
      onRegisterZoomControls({
        zoomIn: () => {
          svg.transition().duration(200).call(zoom.scaleBy as any, 1.2);
        },
        zoomOut: () => {
          svg.transition().duration(200).call(zoom.scaleBy as any, 0.8);
        },
      });
    }

    // The exported SVG stands alone, with the current background and a dated drawing.
    const serialize = (copy: SVGSVGElement, x: number, y: number, w: number, h: number, scale = 1) => {
      const p = paletteRef.current;
      // An image has no page to take its font from.
      const drawing = d3.select(copy).attr('font-family', 'sans-serif');
      drawing.selectAll('path.hit').remove();
      drawing.insert('rect', ':first-child')
        .attr('x', x).attr('y', y).attr('width', w).attr('height', h).attr('fill', p.background);
      drawing.append('text')
        .attr('x', x + w - 10 / scale).attr('y', y + h - 10 / scale)
        .attr('text-anchor', 'end').attr('font-size', 12 / scale)
        .attr('paint-order', 'stroke').attr('stroke', p.background).attr('stroke-width', 3 / scale)
        .attr('fill', p.label).text(new Date().toLocaleDateString(i18n.resolvedLanguage));
      return new XMLSerializer().serializeToString(copy);
    };

    if (onRegisterGraphControls) {
      onRegisterGraphControls({
        zoomIn: () => svg.transition().duration(200).call(zoom.scaleBy as any, 1.2),
        zoomOut: () => svg.transition().duration(200).call(zoom.scaleBy as any, 0.8),
        snapToGrid: (gridSize = 50) => {
          nodesDataRef.current.forEach((n) => {
            n.x = Math.round(n.x / gridSize) * gridSize;
            n.y = Math.round(n.y / gridSize) * gridSize;
            if (n.fx != null) n.fx = n.x;
            if (n.fy != null) n.fy = n.y;
          });
          updatePositionsRef.current?.();
        },
        exportSvg: () => {
          if (!svgRef.current) return;
          const svgEl = svgRef.current;
          const w = svgEl.clientWidth;
          const h = svgEl.clientHeight;

          const clonedSvg = svgEl.cloneNode(true) as SVGSVGElement;
          clonedSvg.setAttribute('width', String(w));
          clonedSvg.setAttribute('height', String(h));
          clonedSvg.setAttribute('viewBox', `0 0 ${w} ${h}`);
          const svgString = serialize(clonedSvg, 0, 0, w, h);
          const blob = new Blob([svgString], { type: 'image/svg+xml' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = 'interface-map.svg';
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(url);
        },
        exportPng: () => {
          if (!svgRef.current) return;
          const svgEl = svgRef.current;
          const gEl = svgEl.querySelector('g');
          if (!gEl) return;

          const t = d3.zoomTransform(svgEl);
          // Measure the actual drawing, including rotated text, in pre-zoom coordinates.
          const bounds = gEl.getBBox();
          const padding = 40;
          const minX = Math.floor(bounds.x - padding);
          const minY = Math.floor(bounds.y - padding);
          const maxX = Math.ceil(bounds.x + bounds.width + padding);
          const maxY = Math.ceil(bounds.y + bounds.height + padding);

          const worldWidth = Math.max(maxX - minX, 1);
          const worldHeight = Math.max(maxY - minY, 1);

          const deviceScale = Math.max(1, Math.ceil(window.devicePixelRatio || 1));
          // A zoomed-in bundle can be thousands of pixels across. Keep the whole
          // drawing at a uniform scale within an 8192px side and a 16MP canvas.
          const scale = Math.min(t.k, 8192 / (deviceScale * Math.max(worldWidth, worldHeight)),
            Math.sqrt(16_000_000 / (worldWidth * worldHeight)) / deviceScale);
          const exportWidth = Math.max(1, Math.floor(worldWidth * scale));
          const exportHeight = Math.max(1, Math.floor(worldHeight * scale));

          const clonedSvg = svgEl.cloneNode(true) as SVGSVGElement;
          clonedSvg.setAttribute('width', String(exportWidth));
          clonedSvg.setAttribute('height', String(exportHeight));
          clonedSvg.setAttribute('viewBox', `${minX} ${minY} ${worldWidth} ${worldHeight}`);
          clonedSvg.style.width = `${exportWidth}px`;
          clonedSvg.style.height = `${exportHeight}px`;

          // Remove drop-shadow filters
          clonedSvg.querySelectorAll('[style*="drop-shadow"]').forEach((el) => {
            (el as HTMLElement).style.filter = 'none';
          });
          // Reposition content so viewBox starts at (0,0)
          const mainG = clonedSvg.querySelector('g');
          if (mainG) {
            mainG.setAttribute('transform', 'translate(0,0) scale(1)');
          }

          const svgString = serialize(clonedSvg, minX, minY, worldWidth, worldHeight, scale);

          const canvasScale = deviceScale;
          const canvasWidth = exportWidth * canvasScale;
          const canvasHeight = exportHeight * canvasScale;
          const canvas = document.createElement('canvas');
          canvas.width = canvasWidth;
          canvas.height = canvasHeight;
          const ctx = canvas.getContext('2d');

          if (!ctx) return;
          (ctx as any).imageSmoothingEnabled = false;
          (ctx as any).imageSmoothingQuality = 'high';

          const img = new Image();
          img.crossOrigin = 'anonymous';
          const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
          const dataUrl = URL.createObjectURL(svgBlob);

          img.onload = () => {
            ctx!.save();
            ctx!.scale(canvasScale, canvasScale);
            ctx!.fillStyle = paletteRef.current.background;
            ctx!.fillRect(0, 0, exportWidth, exportHeight);
            ctx!.drawImage(img, 0, 0);
            ctx!.restore();

            canvas.toBlob((blob) => {
              if (blob) {
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = 'interface-map.png';
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(url);
              } else {
                const pngUrl = canvas.toDataURL('image/png');
                const link = document.createElement('a');
                link.href = pngUrl;
                link.download = 'interface-map.png';
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
              }
            }, 'image/png');
            URL.revokeObjectURL(dataUrl);
          };

          img.onerror = (err) => {
            console.error('PNG export - image load failed:', err);
            URL.revokeObjectURL(dataUrl);
          };

          img.src = dataUrl;
        },
      });
    }

    // --- Links ---
    const linkGroup = g.append('g').attr('class', 'links');

    const link = linkGroup
      .selectAll('path.visual')
      .data(linksData)
      .enter().append('path')
      .attr('class', 'visual')
      .attr('fill', 'none')
      .style('pointer-events', 'none');

    const linkHit = linkGroup
      .selectAll('path.hit')
      .data(linksData)
      .enter().append('path')
      .attr('class', 'hit')
      .attr('stroke', 'transparent')
      .attr('stroke-width', 10)
      .attr('fill', 'none')
      .style('pointer-events', 'stroke')
      .on('click', (event, d: any) => {
        event.stopPropagation();
        if (onSelectLink) onSelectLink(d.id);
      });

    // Keep full names readable on hover, even in a bundle of parallel links.
    linkHit.append('title').text(d => resolveLinkLabel(d, 'name'));

    // --- Link Labels ---
    const labelLayer = g.append('g').attr('class', 'link-labels');
    const linkLabel = labelLayer.selectAll('text')
      .data(linksData)
      .enter().append('text')
      .text((d: any) => resolveLinkLabel(d, labelModeRef.current))
      .attr('font-size', '10px')
      .attr('text-anchor', 'middle')
      .attr('dominant-baseline', 'middle')
      .attr('paint-order', 'stroke')
      .attr('stroke-width', 3)
      .style('pointer-events', 'none');

    linkLabel.each(measureLabel);

    // --- Nodes ---
    const node = g.append('g')
      .attr('class', 'nodes')
      .selectAll('g')
      .data(nodesData)
      .enter().append('g')
      .attr('data-node-id', (d: any) => d.id)
      .call(d3.drag<any, any>()
        .on('start', dragstarted)
        .on('drag', dragged)
        .on('end', dragended)
      )
      .on('click', (event, d) => {
        if (onSelectNode) onSelectNode(d.id);
        event.stopPropagation();
      });

    // App Nodes
    node.filter((d: any) => !d.isMiddleware)
      .append('rect')
      .attr('width', NODE_WIDTH)
      .attr('height', NODE_HEIGHT)
      .attr('x', -NODE_WIDTH / 2)
      .attr('y', -NODE_HEIGHT / 2)
      .attr('rx', NODE_RADIUS)
      .attr('ry', NODE_RADIUS)
      .style('filter', 'drop-shadow(0px 2px 4px rgba(0,0,0,0.1))');

    // Middleware Nodes
    node.filter((d: any) => d.isMiddleware)
      .append('rect')
      .attr('width', (d: any) => d.mwSize || MW_SIZE)
      .attr('height', (d: any) => d.mwSize || MW_SIZE)
      .attr('x', (d: any) => -((d.mwSize || MW_SIZE) / 2))
      .attr('y', (d: any) => -((d.mwSize || MW_SIZE) / 2))
      .attr('transform', 'rotate(45)');

    // Labels
    node.append('text')
      .attr('class', 'node-name')
      .text((d: any) => d.name)
      .attr('text-anchor', 'middle')
      .attr('dy', (d: any) => d.isMiddleware ? '0.3em' : '-0.2em')
      .attr('font-size', (d: any) => d.isMiddleware ? '10px' : '14px')
      .attr('font-weight', 500);

    node.filter((d: any) => !d.isMiddleware)
      .append('text')
      .attr('class', 'node-count')
      .text((d: any) => d.detail ?? t('it:pages.maps.interfaceCount', { count: d.totalInterfaces }))
      .attr('text-anchor', 'middle')
      .attr('dy', '1.2em')
      .attr('font-size', '12px');

    // A middleware deployment says which one under its shape.
    node.filter((d: any) => d.isMiddleware && !!d.detail)
      .append('text')
      .attr('class', 'node-count')
      .text((d: any) => d.detail)
      .attr('text-anchor', 'middle')
      .attr('y', (d: any) => (d.mwSize || MW_SIZE) * 0.71 + 12)
      .attr('font-size', '10px');

    // A crossing node can hide the chosen label. Keep only that label above the nodes.
    const topLabel = g.append('g').attr('class', 'link-labels').node();

    // --- Paint ---
    // Every color of the map comes from here, one place for the first paint, a rebuild and a
    // theme change. A rebuild paints the selection it already has: the selection effect does
    // not run on a rebuild (its dependencies did not change), so without this the highlight
    // of a selected node or link was lost when the data refreshed under the person.
    const applyPaint = () => {
      const p = paletteRef.current;
      const { nodeId, linkId } = selectedRef.current;
      const isNodeSelected = (d: any) => d.id === nodeId;
      const isLinkSelected = (d: any) =>
        (!!nodeId && (d.source.id === nodeId || d.target.id === nodeId)) ||
        (!!linkId && d.id === linkId);

      defs.select('#arrow-normal path').attr('fill', p.link);
      defs.select('#arrow-selected path').attr('fill', p.linkSelected);

      link
        .attr('stroke', (d: any) => (isLinkSelected(d) ? p.linkSelected : p.link))
        .attr('stroke-width', (d: any) => (isLinkSelected(d) ? 2 : 1.5))
        .attr('marker-end', (d: any) => (isLinkSelected(d) ? 'url(#arrow-selected)' : 'url(#arrow-normal)'));

      if (topLabel) {
        if (topLabel.firstChild) labelLayer.node()!.appendChild(topLabel.firstChild);
        const selected = linkId && linkLabel.filter((d) => d.id === linkId).node();
        if (selected) topLabel.appendChild(selected);
      }
      if (linksData.length > 100) {
        // Emphasise the selected route on screen. The standalone exports keep the other labels.
        g.classed('focused', !!linkId);
        linkLabel.classed('selected', isLinkSelected);
        if (linkId) link.filter(isLinkSelected).raise();
      }

      linkLabel
        .attr('fill', p.label)
        .attr('stroke', p.halo);

      node.select('rect')
        .attr('fill', (d: any) => (d.isMiddleware ? p.mwFill : p.paper))
        .attr('stroke', (d: any) => {
          if (d.isMiddleware) return p.mwStroke;
          return isNodeSelected(d) ? p.selectedStroke : p.nodeStroke;
        })
        .attr('stroke-width', (d: any) => (isNodeSelected(d) ? 3 : d.isMiddleware ? 2 : 1));

      node.selectAll('text.node-name')
        .attr('fill', (d: any) => (d.isMiddleware ? p.mwText : p.nodeText));
      node.selectAll('text.node-count')
        .attr('fill', p.countText);
    };
    paintRef.current = applyPaint;
    applyPaint();

    const computeLinkGeometry = (d: any) => {
      const sourceNode = d.source;
      const targetNode = d.target;

      const sourceX = sourceNode.x;
      const sourceY = sourceNode.y;
      const targetX = targetNode.x;
      const targetY = targetNode.y;

      const dist = Math.hypot(targetX - sourceX, targetY - sourceY);

      if (dist === 0) {
        return {
          pathD: 'M0,0L0,0',
          midX: sourceX,
          midY: sourceY,
          labelX: sourceX,
          labelY: sourceY,
          angleDeg: 0,
          labelWidth: 0,
          ny: 0,
        };
      }

      return parallelGeometry(sourceNode, targetNode, d.parallelOffset, dist);
    };

    const updatePositions = () => {
      // Pre-compute geometry for links
      linksData.forEach((d: any) => {
        (d as any).__geom = computeLinkGeometry(d);
      });

      const pathAccessor = (d: any) => (d as any).__geom.pathD;

      link.attr('d', pathAccessor as any);
      linkHit.attr('d', pathAccessor as any);

      // At a crossing, move the second label along its own straight segment if it fits there.
      const occupied = d3.quadtree<[number, number]>();
      linkLabel.attr('transform', function (d: any) {
        const geom = (d as any).__geom;
        if (!geom) return null;
        const { labelX, labelY, angleDeg } = geom;
        const n = d.textWidth > geom.labelWidth
          ? Math.max(0, Math.floor(d.label.length * geom.labelWidth / d.textWidth) - 2)
          : d.label.length;
        if (d.shown !== n) {
          const letters = Array.from(d.label as string);
          // Keep the usage count, environments and warnings together when the name is long.
          const suffix = Math.min(n, Math.max(d.suffix, Math.floor(n / 2)));
          if (n < 3) this.textContent = geom.labelWidth >= 10 ? '…' : '';
          else if (n < letters.length) {
            this.textContent = letters.slice(0, n - suffix).join('') + '…' + letters.slice(-suffix).join('');
          } else this.textContent = d.label;
          d.shown = n;
        }
        const angle = angleDeg * Math.PI / 180;
        const space = Math.max(0, (geom.labelWidth - d.textWidth) / 2);
        for (const shift of [0, -56, 56, -96, 96]) {
          if (Math.abs(shift) > space) continue;
          const x = labelX + shift * Math.cos(angle), y = labelY + shift * Math.sin(angle);
          if (occupied.find(x, y, 44)) continue;
          occupied.add([x, y]);
          return `translate(${x},${y}) rotate(${angleDeg})`;
        }
        return `translate(${labelX},${labelY}) rotate(${angleDeg})`;
      });

      node.attr('transform', (d: any) => `translate(${d.x},${d.y})`);
    };
    updatePositionsRef.current = updatePositions;

    // --- Simulation Tick ---
    simulation.on('tick', updatePositions);

    // A single SVG measurement includes the actual names, diamonds and parallel links.
    // The transform also seeds the wheel and toolbar, even below their usual minimum.
    updatePositions();
    let fitted: d3.ZoomTransform | undefined;
    const fit = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (!w || !h || !nodesData.length) return;
      const box = g.node()!.getBBox();
      if (!box.width || !box.height) return;
      const k = Math.min(1,
        Math.max(w - 2 * FIT_SIDE_PADDING, w / 2) / box.width,
        Math.max(h - 2 * FIT_VERTICAL_PADDING, h / 2) / box.height);
      zoom.scaleExtent([Math.min(k, ZOOM_MIN), ZOOM_MAX]);
      fitted = d3.zoomIdentity.translate(w / 2, h / 2).scale(k)
        .translate(-box.x - box.width / 2, -box.y - box.height / 2);
      frameRef.current = { fitted, fit };
      svg.call(zoom.transform, fitted);
    };
    fit();

    // A resize changes the viewport, not the layout. Leave a manual zoom or pan
    // alone. Opening the detail panel must not cancel the selection's centering.
    let lastWidth = width;
    let lastHeight = height;
    const observer = new ResizeObserver(() => {
      if (lastWidth === container.clientWidth && lastHeight === container.clientHeight) return;
      lastWidth = container.clientWidth;
      lastHeight = container.clientHeight;
      if (!fitted || d3.zoomTransform(svgEl) === fitted) fit();
    });
    observer.observe(container);

    // --- Drag Handlers ---
    function dragstarted(event: any, d: any) {
      if (!event.active && !frozenRef.current) simulation.alphaTarget(0.15).restart();
      d.fx = d.x;
      d.fy = d.y;
    }

    function dragged(event: any, d: any) {
      d.fx = event.x;
      d.fy = event.y;
      if (frozenRef.current) {
        d.x = event.x;
        d.y = event.y;
        updatePositions();
      }
    }

    function dragended(event: any, d: any) {
      if (!event.active && !frozenRef.current) simulation.alphaTarget(0);
      d.fx = null;
      d.fy = null;
    }

    return () => {
      observer.disconnect();
      svg.interrupt().on('.zoom', null);
      simulation.stop();
      if (simulationRef.current === simulation) simulationRef.current = null;
    };
  }, [nodes, links, t]);

  // The label of the links: text only. Changing the choice never rebuilds the simulation,
  // moves the view, thaws the map or clears the selection: the labels are repainted in place.
  useEffect(() => {
    if (labelModeRef.current === linkLabelMode) return;
    labelModeRef.current = linkLabelMode;
    if (!svgRef.current) return;
    const labels = d3.select(svgRef.current)
      .selectAll<SVGTextElement, MapGraphLink>('.link-labels text')
      .text(d => resolveLinkLabel(d, linkLabelMode));
    labels.each(measureLabel);
    updatePositionsRef.current?.();
  }, [linkLabelMode]);

  // Painting and centering are independent. Changing the theme preserves manual zoom.
  useEffect(() => {
    paletteRef.current = palette;
    selectedRef.current = { nodeId: selectedNodeId, linkId: selectedLinkId };
    paintRef.current?.();
  }, [selectedNodeId, selectedLinkId, palette]);

  useEffect(() => {
    const svgEl = svgRef.current;
    const zoom = zoomRef.current;
    if (!svgEl || !zoom || !autoCenter) return;
    const svg = d3.select(svgEl);

    let focusX: number | null = null;
    let focusY: number | null = null;

    if (selectedNodeId) {
      // Use simulation coordinates from the bound datum rather than DOM geometry
      let nodeDatum: any | null = null;
      svg.selectAll<SVGGElement, any>('.nodes g')
        .each((d) => {
          if (d && d.id === selectedNodeId) {
            nodeDatum = d;
          }
        });
      if (nodeDatum && typeof nodeDatum.x === 'number' && typeof nodeDatum.y === 'number') {
        focusX = nodeDatum.x;
        focusY = nodeDatum.y;
      }
    } else if (selectedLinkId) {
      const labelEls = svgEl.querySelectorAll('.link-labels text');
      for (let i = 0; i < labelEls.length; i += 1) {
        const el = labelEls[i] as SVGGraphicsElement;
        const datum: any = (el as any).__data__;
        if (datum && datum.id === selectedLinkId && datum.__geom) {
          focusX = datum.__geom.labelX;
          focusY = datum.__geom.labelY;
          break;
        }
      }
    }

    const frame = frameRef.current;
    const current = d3.zoomTransform(svgEl);
    if (frame) {
      // A dense map can fit at a fraction of readable size. Follow the selection
      // at natural scale, then fit again only if the user left that zoom intact.
      if (!selectedLinkId && !selectedNodeId && current === frame.focus) {
        frame.fit();
        return;
      }
      if (current === frame.fitted && frame.fitted.k >= 0.5) {
        frame.fit();
        return;
      }
      if (focusX != null && focusY != null && frame.fitted.k < 0.5 && (current === frame.fitted || current === frame.focus)) {
        frame.focus = d3.zoomIdentity.translate(svgEl.width.baseVal.value / 2 - focusX, svgEl.height.baseVal.value / 2 - focusY);
        svg.interrupt().call(zoom.transform, frame.focus);
        return;
      }
    }
    if (focusX != null && focusY != null) svg.transition().duration(200).call(zoom.translateTo, focusX, focusY);
  }, [selectedNodeId, selectedLinkId, autoCenter, nodes, links]);

  const handleBgClick = () => {
    if (onClearSelection) {
      onClearSelection();
      return;
    }
    if (onSelectNode) onSelectNode(null);
    if (onSelectLink) onSelectLink(null);
  };

  return (
    <Box
      sx={{
        width: '100%',
        height: '100%',
        bgcolor: 'background.default',
        overflow: 'hidden',
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 2,
        '& .focused .link-labels text:not(.selected)': { opacity: 0.1 },
        '& .focused .links .visual[marker-end="url(#arrow-normal)"]': { opacity: 0.2 },
      }}
      onClick={handleBgClick}
    >
      <svg
        ref={svgRef}
        width="100%"
        height="100%"
        style={{ display: 'block' }}
      />
    </Box>
  );
}
