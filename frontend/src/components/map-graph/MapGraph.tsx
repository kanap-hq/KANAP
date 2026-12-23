import { useEffect, useMemo, useRef } from 'react';
import * as d3 from 'd3';
import { Box, useTheme } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { formatDocumentDate } from '../../lib/dateFormat';
import { resolveKanapPalette } from '../../pages/tasks/theme/taskDetailTokens';

/** The outline of a node: a rectangle around its centre, or a square standing on a corner. */
export type MapBox = { width: number; height: number; radius: number; diamond?: boolean };

export type MapNode = { id: string; name: string; x?: number; y?: number; fx?: number | null; fy?: number | null };
export type MapLink<N extends MapNode> = {
  id: string;
  source: string | N;
  target: string | N;
  /** The routes the link is a part of. Choosing a link highlights each of its routes from one end to the other. */
  paths?: string[];
};
export type PlacedNode<N extends MapNode> = N & { x: number; y: number; vx: number; vy: number; /** Room its parallel links need. */ margin?: number };
export type MapSpring<N extends MapNode> = { source: PlacedNode<N>; target: PlacedNode<N>; distance: number };
export type NodeSelection<N extends MapNode> = d3.Selection<SVGGElement, PlacedNode<N>, SVGGElement, unknown>;

/**
 * What a map draws, on the drawing every map shares (framing, links, labels, selection, theme, exports). A map
 * gives a stable object: another one lays the map out again.
 */
export type MapModel<N extends MapNode, L extends MapLink<N>> = {
  box: (node: N) => MapBox;
  /** Every label the person can choose for a link: the longest gives its length, so another choice never moves the nodes. */
  labels: (link: L) => string[];
  /** Distance a node keeps from the others. */
  room: (node: N) => number;
  /** Forces of its own, besides those of every map. */
  forces?: (simulation: d3.Simulation<PlacedNode<N>, undefined>, size: { width: number; height: number }) => void;
  /** Starting places, when the map knows better than the simulation. */
  seed?: (nodes: PlacedNode<N>[], springs: MapSpring<N>[]) => void;
  /** Draws the nodes; their name goes in a `text.node-name`, cut to the box when it is a rectangle. */
  drawNodes: (node: NodeSelection<N>) => void;
  /** Called at every change of theme or selection. */
  paintNodes: (node: NodeSelection<N>, theme: Theme, isSelected: (node: N) => boolean) => void;
  /** Hover text of a node, after its full name when the box cuts it. */
  nodeTitle?: (node: N) => string | undefined;
  /** Something drawn under the links; the answer places it again when the nodes move, or paints it. */
  underlay?: (layer: d3.Selection<SVGGElement, unknown, null, undefined>, nodeById: Map<string, PlacedNode<N>>) => { place: () => void; paint: (theme: Theme) => void };
  /** Hover text of a link. */
  linkTitle: (link: L) => string;
  /** An arrow at each end. */
  bothWays?: (link: L) => boolean;
  /** Name of the exported files. */
  fileName: string;
};

/** The colors every map paints with, resolved from the theme: one code serves light and dark. */
function resolveMapPalette(theme: Theme) {
  const kanap = mapTokens(theme);
  return {
    background: theme.palette.background.default,
    link: kanap.text.tertiary,
    linkSelected: kanap.text.primary,
    label: kanap.text.primary,
    halo: theme.palette.background.default,
  };
}

/** The app theme carries the resolved kanap palette; a bare MUI theme (a test without a provider) falls back on the same tokens. */
export function mapTokens(theme: Theme) {
  return theme.palette.kanap ?? resolveKanapPalette(theme.palette.mode === 'dark' ? 'dark' : 'light');
}

export type GraphControlsApi = {
  zoomIn: () => void;
  zoomOut: () => void;
  snapToGrid: (gridSize?: number) => void;
  exportSvg: () => void;
  exportPng: () => void;
};

/** What the frame of a map gives its drawing. */
export type MapViewProps = {
  frozen?: boolean;
  autoCenter?: boolean;
  onRegisterGraphControls?: (api: GraphControlsApi) => void;
};

/** What a page gives its drawing: the selection, and what a click does. */
export type MapSelectionProps = {
  selectedNodeId?: string | null;
  selectedLinkId?: string | null;
  /** The routes to highlight, when they are not every route of the selected link. */
  selectedPaths?: string[];
  onSelectNode?: (nodeId: string | null) => void;
  onSelectLink?: (linkId: string | null) => void;
  onClearSelection?: () => void;
};

type Props<N extends MapNode, L extends MapLink<N>> = MapViewProps & MapSelectionProps & {
  nodes: N[];
  links: L[];
  model: MapModel<N, L>;
  /** The label of a link. Another function writes the labels again in place. */
  labelOf: (link: L) => string;
};

/** The scale that shows a drawing whole in a map of this size, natural at most. */
function fitScale(mapWidth: number, mapHeight: number, width: number, height: number) {
  return Math.min(1,
    Math.max(mapWidth - 2 * FIT_SIDE_PADDING, mapWidth / 2) / width,
    Math.max(mapHeight - 2 * FIT_VERTICAL_PADDING, mapHeight / 2) / height);
}

// Leave room for the widest label choice so switching labels never moves the nodes.
function linkLength(labels: string[]) {
  return Math.min(540, Math.max(360, Math.max(0, ...labels.map((label) => label.length)) * 6 + 230));
}

/** The most link and node pairs compared at each step of the layout. */
const CLEAR_LIMIT = 100_000;

/** How far a node must move to leave a link that is not its own, and where along the link it stands. */
function overlap({ source, target, width }: any, node: any, gap: number) {
  const dx = target.x - source.x, dy = target.y - source.y, length = Math.hypot(dx, dy);
  const along = ((node.x - source.x) * dx + (node.y - source.y) * dy) / (length * length);
  if (!(along > 0 && along < 1)) return null;
  const nx = -dy / length, ny = dx / length;
  const away = (node.x - source.x) * nx + (node.y - source.y) * ny;
  const depth = (Math.abs(nx) * node.box.width + Math.abs(ny) * node.box.height + width) / 2 + gap - Math.abs(away);
  const side = Math.sign(away || 1);
  return depth > 0 ? { x: nx * side * depth, y: ny * side * depth, along } : null;
}

/** Moves the nodes off the links that are not theirs: a link that goes behind a box seems to end there. */
function clearLinks(springs: any[]) {
  let nodes: any[] = [];
  const move = (node: any, x: number, y: number) => { node.vx += x; node.vy += y; };
  const force = (alpha: number) => {
    if (springs.length * nodes.length > CLEAR_LIMIT) return;
    // The other forces fade as the layout settles. This one has the last word.
    const strength = Math.max(3 * alpha, 0.15);
    for (const spring of springs) {
      const { source, target } = spring;
      for (const node of nodes) {
        const over = node !== source && node !== target && overlap(spring, node, 14);
        if (!over) continue;
        const x = over.x * strength, y = over.y * strength;
        move(node, x, y);
        move(source, -x * (1 - over.along), -y * (1 - over.along));
        move(target, -x * over.along, -y * over.along);
      }
    }
  };
  force.initialize = (all: any[]) => { nodes = all; };
  return force;
}

/** What makes a drawing hard to read: links behind the box of another node, then links that cross. */
function countTangles(springs: any[], nodes: any[]) {
  const side = (a: any, b: any, c: any) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  let tangles = 0;
  springs.forEach((spring, index) => {
    const { source: a, target: b } = spring;
    for (const node of nodes) if (node !== a && node !== b && overlap(spring, node, 0)) tangles += 4;
    for (const { source: c, target: d } of springs.slice(index + 1)) {
      if (a !== c && a !== d && b !== c && b !== d && side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) tangles += 1;
    }
  });
  return tangles;
}

/** Room between the texts of a node and the sides of its box. */
const NAME_PADDING = 8;

/** Cuts a text its box cannot hold, and gives it whole when it did. */
function fitText(text: SVGTextElement | null, width: number) {
  const name = text?.textContent ?? '';
  const full = text?.getComputedTextLength?.() ?? 0;
  if (!text || full <= width) return null;
  const letters = Array.from(name);
  let kept = Math.ceil(letters.length * width / full);
  do text.textContent = letters.slice(0, --kept).join('').trimEnd() + '…';
  while (kept > 1 && text.getComputedTextLength() > width);
  return name;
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

/** The links of a selection: the chosen one, and those that share its paths, or the paths asked for. */
function routeLinks(links: any[], linkId: string | null | undefined, paths?: string[]) {
  if (!linkId) return [];
  const route = new Set(paths ?? links.find((d) => d.id === linkId)?.paths);
  return links.filter((d) => d.id === linkId || d.paths?.some((path: string) => route.has(path)));
}

type Outline = { x: number; y: number; box: MapBox };

// Intersect a ray from the centre with the actual diamond or rectangle.
function boundary({ x: cx, y: cy, box }: Outline, dx: number, dy: number) {
  if (box.diamond) {
    const ratio = (Math.abs(dx) + Math.abs(dy)) * Math.SQRT2 / box.width;
    return { x: cx + dx / ratio, y: cy + dy / ratio };
  }
  // The straight part of each side ends before the rounded corners.
  const w = box.width / 2;
  const h = box.height / 2;
  const x = Math.abs(dx) / w;
  const y = Math.abs(dy) / h;
  return x > y
    ? { x: cx + dx / x, y: cy + Math.sign(dy) * Math.min(Math.abs(dy) / x, h - box.radius) }
    : { x: cx + Math.sign(dx) * Math.min(Math.abs(dx) / y, w - box.radius), y: cy + dy / y };
}

// Only the middle of a parallel path is offset. Its two ends fan back to the nodes,
// even for a bundle wider than both nodes. The label stays on the straight section.
function parallelGeometry(source: Outline, target: Outline, offset: number, distance: number) {
  const ux = (target.x - source.x) / distance;
  const uy = (target.y - source.y) / distance;
  // A manual placement can leave little space. The elbows must stay outside
  // the projected outline, otherwise the arrow points back into its own path.
  const extent = ({ box }: Outline) => box.diamond
    ? Math.max(Math.abs(ux), Math.abs(uy)) * box.width * Math.SQRT1_2
    : (Math.abs(ux) * box.width + Math.abs(uy) * box.height) / 2;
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

/** The drawing of a map: nodes one can move, links with their label, one selection, an export. */
export default function MapGraph<N extends MapNode, L extends MapLink<N>>({
  nodes,
  links,
  model,
  labelOf,
  selectedNodeId,
  selectedLinkId,
  selectedPaths,
  frozen = false,
  autoCenter = true,
  onSelectNode,
  onSelectLink,
  onClearSelection,
  onRegisterGraphControls,
}: Props<N, L>) {
  const { i18n } = useTranslation(['it', 'common']);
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
  const labelRef = useRef(labelOf);
  const palette = useMemo(() => resolveMapPalette(theme), [theme]);
  const paletteRef = useRef(palette);
  const themeRef = useRef(theme);
  const selectedRef = useRef({ nodeId: selectedNodeId, linkId: selectedLinkId, paths: selectedPaths });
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

    nodesData.forEach((n) => { n.box = model.box(n); });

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
        distance = Math.max(distance, linkLength(model.labels(link as L)));
        // A common normal keeps opposite directions on distinct paths too.
        const id = typeof link.source === 'object' ? link.source.id : link.source;
        const direction = id === link.pairSourceId ? 1 : -1;
        link.parallelOffset = direction * (index - (group.length - 1) / 2) * 16;
        link.source = nodeById.get(direction === 1 ? link.pairSourceId : link.pairTargetId);
        link.target = nodeById.get(direction === 1 ? link.pairTargetId : link.pairSourceId);
      });
      const { source, target } = group[0];
      springs.push({ source, target, distance, width: (group.length - 1) * 16 });
      const margin = Math.min(120, (group.length - 1) * 8);
      for (const node of [source, target]) node.margin = Math.max(node.margin ?? 0, margin);
    });

    // --- Simulation Setup ---
    // A spring represents both directions. Only use its order for single edges.
    if (linksData.length === springs.length) model.seed?.(nodesData, springs);
    const simulation = d3.forceSimulation(nodesData)
      .force('link', d3.forceLink(springs).distance((d: any) => d.distance))
      .force('charge', d3.forceManyBody().strength(-800))
      .force('center', d3.forceCenter(width / 2, height / 2))
      // Disconnected groups repel each other indefinitely. Keep them close enough
      // to read at the fitted scale, favouring the wider axis of the map.
      .force('x', d3.forceX(width / 2).strength(0.055))
      .force('y', d3.forceY(height / 2).strength(0.14))
      .force('collide', d3.forceCollide().radius((d: any) => model.room(d) + (d.margin ?? 0)).iterations(3))
      .force('clear', clearLinks(springs));
    model.forces?.(simulation, { width, height });
    simulationRef.current = simulation;

    // Settle small maps before measuring them. Bound the work on larger maps by
    // both the number of nodes and the number of links visited in each tick.
    simulation.stop();
    const tickBudget = Math.max(1, Math.min(300, Math.floor(60000 / Math.max(nodesData.length, linksData.length, 1))));
    // The start decides which boxes end up between two links: try a few on a map small enough to be
    // redone at once, and keep the clearest drawing. The same map always gives the same one.
    const start = nodesData.map(({ x, y }) => ({ x, y }));
    const tries = Math.min(12, Math.max(1, Math.floor(60000 / (nodesData.length + springs.length || 1) ** 2)));
    let best = { tangle: Infinity, places: start };
    for (let turn = 0; turn < tries && best.tangle > 0; turn += 1) {
      const places = turn ? d3.shuffler(d3.randomLcg(turn))([...start]) : start;
      nodesData.forEach((n, i) => Object.assign(n, places[i], { vx: 0, vy: 0 }));
      simulation.alpha(1).tick(tickBudget);
      const tangle = tries > 1 ? countTangles(springs, nodesData) : 0;
      if (tangle < best.tangle) best = { tangle, places: nodesData.map(({ x, y }) => ({ x, y })) };
    }
    nodesData.forEach((n, i) => Object.assign(n, best.places[i], { vx: 0, vy: 0 }));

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
        .attr('orient', 'auto-start-reverse')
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
        .attr('fill', p.label).text(formatDocumentDate(new Date(), i18n.resolvedLanguage ?? 'en'));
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
          link.download = `${model.fileName}.svg`;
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
                link.download = `${model.fileName}.png`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(url);
              } else {
                const pngUrl = canvas.toDataURL('image/png');
                const link = document.createElement('a');
                link.href = pngUrl;
                link.download = `${model.fileName}.png`;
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
    const underlay = model.underlay?.(g.append('g'), nodeById);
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
    linkHit.append('title').text((d) => model.linkTitle(d as L));

    // --- Link Labels ---
    const labelLayer = g.append('g').attr('class', 'link-labels');
    const linkLabel = labelLayer.selectAll('text')
      .data(linksData)
      .enter().append('text')
      .text((d: any) => labelRef.current(d))
      .attr('font-size', '10px')
      .attr('text-anchor', 'middle')
      .attr('dominant-baseline', 'middle')
      .attr('paint-order', 'stroke')
      // Wide enough to cover the line between two words.
      .attr('stroke-width', 5)
      .attr('stroke-linejoin', 'round')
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

    model.drawNodes(node as unknown as NodeSelection<N>);
    node.each(function (d: any) {
      const cut = d.box.diamond ? [] : ['text.node-name', 'text.node-count']
        .map((line) => fitText(this.querySelector<SVGTextElement>(line), d.box.width - 2 * NAME_PADDING));
      const title = [...cut, model.nodeTitle?.(d)].filter(Boolean).join('\n');
      if (title) d3.select(this).append('title').text(title);
    });

    // A crossing node can hide the labels of the chosen route. Keep only those above the nodes.
    const topLabel = g.append('g').attr('class', 'link-labels').node();

    // --- Paint ---
    // Every color of the map comes from here, one place for the first paint, a rebuild and a
    // theme change. A rebuild paints the selection it already has: the selection effect does
    // not run on a rebuild (its dependencies did not change), so without this the highlight
    // of a selected node or link was lost when the data refreshed under the person.
    const applyPaint = () => {
      const p = paletteRef.current;
      const { nodeId, linkId, paths } = selectedRef.current;
      const route = new Set(routeLinks(linksData, linkId, paths));
      const isOnRoute = (d: any) => route.has(d);
      const isNodeSelected = (d: any) => d.id === nodeId;
      const isLinkSelected = (d: any) =>
        (!!nodeId && (d.source.id === nodeId || d.target.id === nodeId)) || isOnRoute(d);

      defs.select('#arrow-normal path').attr('fill', p.link);
      defs.select('#arrow-selected path').attr('fill', p.linkSelected);

      const arrow = (d: any) => (isLinkSelected(d) ? 'url(#arrow-selected)' : 'url(#arrow-normal)');
      link
        .attr('stroke', (d: any) => (isLinkSelected(d) ? p.linkSelected : p.link))
        .attr('stroke-width', (d: any) => (isLinkSelected(d) ? 2 : 1.5))
        .attr('marker-end', arrow)
        .attr('marker-start', (d: any) => (model.bothWays?.(d) ? arrow(d) : null));

      if (topLabel) {
        while (topLabel.firstChild) labelLayer.node()!.appendChild(topLabel.firstChild);
        if (linkId) linkLabel.filter(isOnRoute).each(function raise() { topLabel.appendChild(this); });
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

      underlay?.paint(themeRef.current);
      model.paintNodes(node as unknown as NodeSelection<N>, themeRef.current, isNodeSelected);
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
      underlay?.place();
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
      const k = fitScale(w, h, box.width, box.height);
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
  }, [nodes, links, model]);

  // The label of the links: text only. Changing the choice never rebuilds the simulation,
  // moves the view, thaws the map or clears the selection: the labels are repainted in place.
  useEffect(() => {
    if (labelRef.current === labelOf) return;
    labelRef.current = labelOf;
    if (!svgRef.current) return;
    const labels = d3.select(svgRef.current)
      .selectAll<SVGTextElement, L>('.link-labels text')
      .text(labelOf);
    labels.each(measureLabel);
    updatePositionsRef.current?.();
  }, [labelOf]);

  // Painting and centering are independent. Changing the theme preserves manual zoom.
  useEffect(() => {
    paletteRef.current = palette;
    themeRef.current = theme;
    selectedRef.current = { nodeId: selectedNodeId, linkId: selectedLinkId, paths: selectedPaths };
    paintRef.current?.();
  }, [selectedNodeId, selectedLinkId, selectedPaths, palette, theme]);

  useEffect(() => {
    const svgEl = svgRef.current;
    const zoom = zoomRef.current;
    if (!svgEl || !zoom || !autoCenter) return;
    const svg = d3.select(svgEl);

    let focusX: number | null = null;
    let focusY: number | null = null;
    let focusScale = 1;
    const width = svgEl.width.baseVal.value;
    const height = svgEl.height.baseVal.value;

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
      const drawn = svg.selectAll<SVGTextElement, any>('.link-labels text').data();
      const chosen = drawn.find((d) => d.id === selectedLinkId);
      if (chosen?.__geom) {
        focusX = chosen.__geom.labelX;
        focusY = chosen.__geom.labelY;
      }
      const route = routeLinks(drawn, selectedLinkId, selectedPaths);
      if (route.length > 1 && (frameRef.current?.fitted.k ?? 1) < 0.5) {
        // Show the route from end to end, as close as the map allows.
        const boxes = route.flatMap(({ source, target }) => [source, target]);
        const left = Math.min(...boxes.map((n) => n.x - n.box.width / 2)), right = Math.max(...boxes.map((n) => n.x + n.box.width / 2));
        const top = Math.min(...boxes.map((n) => n.y - n.box.height / 2)), bottom = Math.max(...boxes.map((n) => n.y + n.box.height / 2));
        focusX = (left + right) / 2;
        focusY = (top + bottom) / 2;
        focusScale = fitScale(width, height, right - left, bottom - top);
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
        frame.focus = d3.zoomIdentity.translate(width / 2, height / 2).scale(focusScale).translate(-focusX, -focusY);
        svg.interrupt().call(zoom.transform, frame.focus);
        return;
      }
    }
    if (focusX != null && focusY != null) svg.transition().duration(200).call(zoom.translateTo, focusX, focusY);
  }, [selectedNodeId, selectedLinkId, selectedPaths, autoCenter, nodes, links]);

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
