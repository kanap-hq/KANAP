import { formatDocumentDate } from '../../../lib/dateFormat';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as d3 from 'd3';
import { ThemeProvider } from '@mui/material';

import type { GraphControlsApi } from '../../../components/map-graph/MapGraph';
import InterfaceMapGraph, { MapGraphLink, MapGraphNode } from './InterfaceMapGraph';
import { createAppTheme } from '../../../config/ThemeContext';

// jsdom has no layout and no SVG geometry: the component measures its box through
// clientWidth/clientHeight, and the zoom behaviour measures the map through the svg
// width/height (d3-zoom's default extent, read as `width.baseVal.value`). Both are
// stubbed to one known 1000x600 map so the frame math and the link centering run
// against a fixed viewport.
Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1000 });
Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 });
Object.defineProperty(window.SVGSVGElement.prototype, 'width', { configurable: true, get: () => ({ baseVal: { value: 1000 } }) });
Object.defineProperty(window.SVGSVGElement.prototype, 'height', { configurable: true, get: () => ({ baseVal: { value: 600 } }) });

const WIDTH = 1000;
const HEIGHT = 600;

// jsdom does not measure rendered SVG content. Use the positions computed by d3,
// and allow tests to supply a measured drawing wider than the node rectangles.
Object.defineProperty(SVGElement.prototype, 'getBBox', {
  configurable: true,
  value(this: SVGElement) {
    const points = Array.from(this.querySelectorAll('[data-node-id]'), (el) => (el as any).__data__);
    const xs = points.map(n => n.x);
    const ys = points.map(n => n.y);
    const x = Math.min(...xs) - 80;
    const y = Math.min(...ys) - 25;
    return { x, y, width: Math.max(...xs) + 80 - x, height: Math.max(...ys) + 25 - y };
  },
});
let resize: () => void;
vi.stubGlobal('ResizeObserver', class {
  constructor(callback: () => void) { resize = callback; }
  observe() {}
  disconnect() {}
});

// Every simulation the component builds, so a test can watch the ones it replaces or
// unmounts: the map must not leave a simulation ticking on a graph that is gone.
const simulations = vi.hoisted(() => [] as any[]);
vi.mock('d3', async (importOriginal) => {
  const actual = await importOriginal<typeof import('d3')>();
  return {
    ...actual,
    forceSimulation: (...args: any[]) => {
      const simulation = (actual.forceSimulation as any)(...args);
      simulations.push(simulation);
      return simulation;
    },
  };
});

// A stable `t`: the build effect re-runs on it, so an unstable one would rebuild the
// map on every render and hide the behaviour under test.
const translation = vi.hoisted(() => ({
  t: (key: string) => key,
  i18n: { language: 'en', resolvedLanguage: 'en' },
}));
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => translation,
}));

const makeNode = (id: string, name: string, extra: Partial<MapGraphNode> = {}): MapGraphNode => ({
  id,
  name,
  lifecycle: 'active',
  criticality: 'medium',
  externalFacing: false,
  isMiddleware: false,
  totalInterfaces: 0,
  inDegree: 0,
  outDegree: 0,
  ...extra,
});

const makeLink = (id: string, source: string, target: string, extra: Partial<MapGraphLink> = {}): MapGraphLink => ({
  id,
  interfaceDbId: id,
  interfaceCode: `IF-${id}`,
  source,
  target,
  lifecycle: 'active',
  criticality: 'medium',
  containsPii: false,
  hasMiddleware: false,
  integrationRouteType: 'api',
  ...extra,
});

// The reported map: sixteen nodes in groups the forces push apart. Before the fix the
// view stayed at the identity transform and seven of the sixteen were off the map.
const SPREAD_NODES: MapGraphNode[] = [
  ...Array.from({ length: 12 }, (_, i) => makeNode(`app-${i}`, `Application ${i + 1}`)),
  ...Array.from({ length: 3 }, (_, i) => makeNode(`broker-${i}`, `Broker ${i + 1}`, { isMiddleware: true, totalInterfaces: 6 })),
  makeNode('app-report', 'Reporting'),
];
const SPREAD_LINKS: MapGraphLink[] = [
  ...Array.from({ length: 7 }, (_, i) => makeLink(`if-a${i}`, `app-${i}`, `app-${i + 1}`)),
  ...Array.from({ length: 3 }, (_, i) => makeLink(`if-b${i}`, 'broker-0', `app-${i}`)),
  ...Array.from({ length: 3 }, (_, i) => makeLink(`if-c${i}`, 'app-11', `broker-${i}`)),
];

const SMALL_NODES: MapGraphNode[] = [
  makeNode('solo-1', 'Billing'),
  makeNode('solo-2', 'Shipping'),
  makeNode('solo-3', 'Warehouse'),
];
const SMALL_LINKS: MapGraphLink[] = [makeLink('if-s1', 'solo-1', 'solo-2')];

const PAIR_NODES: MapGraphNode[] = [makeNode('p-1', 'Portal'), makeNode('p-2', 'Ledger')];
const PAIR_LINKS: MapGraphLink[] = [makeLink('if-1', 'p-1', 'p-2')];

const svgOf = (container: HTMLElement) => container.querySelector('svg') as SVGSVGElement;

const nodeDatums = (svgEl: SVGSVGElement): any[] =>
  Array.from(svgEl.querySelectorAll('[data-node-id]')).map((el) => (el as any).__data__);

/** Node centres, mapped to the screen by the view the graph settled on. */
const screenCentres = (svgEl: SVGSVGElement) => {
  const t = d3.zoomTransform(svgEl);
  return nodeDatums(svgEl).map((n) => ({ x: t.applyX(n.x), y: t.applyY(n.y) }));
};

function expectEveryCentreInside(centres: Array<{ x: number; y: number }>) {
  expect(centres.length).toBeGreaterThan(0);
  centres.forEach((p) => {
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x).toBeLessThanOrEqual(WIDTH);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.y).toBeLessThanOrEqual(HEIGHT);
  });
}

describe('InterfaceMapGraph framing', () => {
  beforeEach(() => {
    simulations.length = 0;
  });

  it('keeps the destination clear of the transformation between two relays, independent of input order', () => {
    const nodes = [
      makeNode('b', 'Relay B', { isMiddleware: true }),
      makeNode('end', 'Warehouse'),
      makeNode('start', 'ERP'),
      makeNode('a', 'Relay A', { isMiddleware: true }),
    ];
    const links = [
      makeLink('load', 'b', 'end'),
      makeLink('extract', 'start', 'a'),
      makeLink('transform', 'a', 'b', { labelDetail: 'Transformation · Prod → QA' }),
    ];
    const { container } = render(<InterfaceMapGraph nodes={nodes} links={links} />);
    const svg = svgOf(container);
    const [b, end, start, a] = screenCentres(svg);
    expectEveryCentreInside([start, a, b, end]);
    expect(start.x + 120).toBeLessThan(a.x);
    expect(a.x + 120).toBeLessThan(b.x);
    expect(b.x + 120).toBeLessThan(end.x);
  });

  it('frames every node at first display', () => {
    const { container } = render(<InterfaceMapGraph nodes={SPREAD_NODES} links={SPREAD_LINKS} />);
    const svgEl = svgOf(container);
    expect(svgEl.querySelectorAll('[data-node-id]').length).toBe(SPREAD_NODES.length);

    const t = d3.zoomTransform(svgEl);
    // The content spreads past the map, so the frame had to zoom out to show it all.
    expect(t.k).toBeGreaterThan(0);
    expect(t.k).toBeLessThan(1);

    expectEveryCentreInside(screenCentres(svgEl));
  });

  it('fits a drawing wider than the usual zoom range and zooms from that scale', () => {
    const { container } = render(<InterfaceMapGraph nodes={PAIR_NODES} links={PAIR_LINKS} />);
    const svg = svgOf(container);
    const viewport = svg.parentElement!;
    const drawing = svg.querySelector('g')!;
    Object.defineProperty(drawing, 'getBBox', { value: () => ({ x: -7200, y: 0, width: 14000, height: 500 }) });
    Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 900 });
    resize();
    const transform = d3.zoomTransform(svg);
    expect(transform.k).toBeLessThan(0.1);
    expect(transform.applyX(-7200)).toBeGreaterThanOrEqual(60);
    expect(transform.applyX(6800)).toBeLessThanOrEqual(840);
    fireEvent.wheel(svg, { deltaY: -10 });
    expect(d3.zoomTransform(svg).k).toBeGreaterThan(transform.k);
    expect(d3.zoomTransform(svg).k).toBeLessThan(0.1);
  });

  it('zooms into a dense map on selection and returns to the frame unless the user zoomed', () => {
    const props = { nodes: PAIR_NODES, links: PAIR_LINKS };
    const { container, rerender } = render(<InterfaceMapGraph {...props} />);
    const svg = svgOf(container);
    Object.defineProperty(svg.querySelector('g')!, 'getBBox', {
      value: () => ({ x: -7200, y: 0, width: 14000, height: 500 }),
    });
    Object.defineProperty(svg.parentElement!, 'clientWidth', { configurable: true, value: 900 });
    resize();
    const initial = d3.zoomTransform(svg);
    expect(initial.k).toBeLessThan(0.1);
    rerender(<InterfaceMapGraph {...props} selectedLinkId="if-1" autoCenter={false} />);
    expect(d3.zoomTransform(svg)).toEqual(initial);
    rerender(<InterfaceMapGraph {...props} selectedLinkId="if-1" />);
    const focus = d3.zoomTransform(svg);
    expect(focus.k).toBeCloseTo(1);
    rerender(<InterfaceMapGraph {...props} selectedLinkId="if-1" linkLabelMode="name" />);
    expect(d3.zoomTransform(svg)).toEqual(focus);
    rerender(<InterfaceMapGraph {...props} />);
    expect(d3.zoomTransform(svg)).toEqual(initial);
    rerender(<InterfaceMapGraph {...props} selectedLinkId="if-1" />);
    fireEvent.wheel(svg, { deltaY: -100 });
    const manual = d3.zoomTransform(svg);
    expect(manual.k).toBeGreaterThan(focus.k);
    rerender(<InterfaceMapGraph {...props} />);
    expect(d3.zoomTransform(svg)).toEqual(manual);
  });

  it('settles only once and keeps manual zoom on resize or label changes', () => {
    const { container, rerender } = render(<InterfaceMapGraph nodes={SPREAD_NODES} links={SPREAD_LINKS} frozen />);
    const svg = svgOf(container);
    const initial = d3.zoomTransform(svg);
    fireEvent.wheel(svg, { deltaY: -100 });
    const manual = d3.zoomTransform(svg);
    expect(manual.k).toBeGreaterThan(initial.k);
    Object.defineProperty(svg.parentElement!, 'clientWidth', { value: 700 });
    resize();
    rerender(<InterfaceMapGraph nodes={SPREAD_NODES} links={SPREAD_LINKS} frozen linkLabelMode="name" />);
    expect(d3.zoomTransform(svg)).toEqual(manual);
    expect(simulations).toHaveLength(1);
  });

  it('frames isolated nodes that no link holds together', () => {
    const { container } = render(<InterfaceMapGraph nodes={SMALL_NODES} links={[]} />);
    const svgEl = svgOf(container);
    expect(svgEl.querySelectorAll('[data-node-id]').length).toBe(SMALL_NODES.length);
    expectEveryCentreInside(screenCentres(svgEl));
  });

  it('does not zoom in on a map smaller than the viewport', () => {
    const { container } = render(<InterfaceMapGraph nodes={[SPREAD_NODES[0]]} links={[]} />);
    const svgEl = svgOf(container);
    const t = d3.zoomTransform(svgEl);
    // The frame zooms out to fit, never in: a single node stays at its readable size,
    // centred by the layout.
    expect(t.k).toBe(1);
    const centres = screenCentres(svgEl);
    expect(centres.length).toBe(1);
    expect(centres[0].x).toBeCloseTo(WIDTH / 2, 0);
    expect(centres[0].y).toBeCloseTo(HEIGHT / 2, 0);
  });

  it('leaves an empty map at its default view', () => {
    const { container } = render(<InterfaceMapGraph nodes={[]} links={[]} />);
    const svgEl = svgOf(container);
    expect(svgEl.querySelectorAll('[data-node-id]').length).toBe(0);
    const t = d3.zoomTransform(svgEl);
    expect(t.k).toBe(1);
    expect(t.x).toBe(0);
    expect(t.y).toBe(0);
  });

  it('reframes when the filter changes the content, and stops the simulation it replaces', () => {
    const { container, rerender } = render(<InterfaceMapGraph nodes={SPREAD_NODES} links={SPREAD_LINKS} />);
    const svgEl = svgOf(container);
    const before = d3.zoomTransform(svgEl);
    const buildsBefore = simulations.length;
    const replaced = simulations[buildsBefore - 1];
    const stopSpy = vi.spyOn(replaced, 'stop');

    // What a filter change does to the graph: new arrays, a new build.
    rerender(<InterfaceMapGraph nodes={SMALL_NODES} links={SMALL_LINKS} />);

    // The simulation of the previous build is stopped: no timer keeps running on it.
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(simulations.length).toBe(buildsBefore + 1);

    const after = d3.zoomTransform(svgEl);
    expect({ k: after.k, x: after.x, y: after.y }).not.toEqual({ k: before.k, x: before.x, y: before.y });
    const centres = screenCentres(svgEl);
    expect(centres.length).toBe(SMALL_NODES.length);
    expectEveryCentreInside(centres);
  });

  it('leaves the chosen view alone on a plain re-render', () => {
    const { container, rerender } = render(<InterfaceMapGraph nodes={PAIR_NODES} links={PAIR_LINKS} />);
    const svgEl = svgOf(container);
    const before = d3.zoomTransform(svgEl);
    const buildsBefore = simulations.length;

    // A selection with the centering switch off, same content: the build must not run,
    // so the person's zoom and pan survive the re-render.
    rerender(<InterfaceMapGraph nodes={PAIR_NODES} links={PAIR_LINKS} selectedNodeId="p-2" autoCenter={false} />);

    const after = d3.zoomTransform(svgEl);
    expect(after.k).toBe(before.k);
    expect(after.x).toBe(before.x);
    expect(after.y).toBe(before.y);
    expect(simulations.length).toBe(buildsBefore);
  });

  it('centers a selected incoming link on the framed map', async () => {
    const { container, rerender } = render(<InterfaceMapGraph nodes={PAIR_NODES} links={PAIR_LINKS} />);
    const svgEl = svgOf(container);
    const framed = d3.zoomTransform(svgEl);

    const labelEl = svgEl.querySelector('.link-labels text');
    expect(labelEl).toBeTruthy();
    const { labelX, labelY } = (labelEl as any).__data__.__geom;

    // The page selects the incoming link once the map is up (focusInterfaceId): the
    // centering must still land on the framed view, at the frame's scale.
    rerender(<InterfaceMapGraph nodes={PAIR_NODES} links={PAIR_LINKS} selectedLinkId="if-1" />);

    await waitFor(() => {
      const t = d3.zoomTransform(svgEl);
      expect(t.k).toBeCloseTo(framed.k, 3);
      expect(t.applyX(labelX)).toBeCloseTo(WIDTH / 2, 0);
      expect(t.applyY(labelY)).toBeCloseTo(HEIGHT / 2, 0);
    }, { timeout: 3_000 });
  });

  it('bounds the settle on a large map so the page is not blocked', () => {
    const many = Array.from({ length: 400 }, (_, i) => makeNode(`big-${i}`, `Node ${i}`));
    const { container } = render(<InterfaceMapGraph nodes={many} links={[]} />);
    const svgEl = svgOf(container);
    expect(svgEl.querySelectorAll('[data-node-id]').length).toBe(400);

    // The tick budget stops the one-time settle early on a map this size (a full
    // convergence would cost several times more), and the frame fits the positions
    // that were reached: finite, at a usable scale.
    const simulation = simulations[simulations.length - 1];
    expect(simulation.alpha()).toBeGreaterThan(simulation.alphaMin());
    nodeDatums(svgEl).forEach((n) => {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
    });
    const t = d3.zoomTransform(svgEl);
    expect(Number.isFinite(t.k)).toBe(true);
    expect(t.k).toBeGreaterThan(0);
  });

  it('stops the simulation at unmount and keeps the layout at rest meanwhile', async () => {
    const { container, unmount } = render(<InterfaceMapGraph nodes={SMALL_NODES} links={SMALL_LINKS} />);
    const svgEl = svgOf(container);

    // The settle happens before the first paint, so nothing keeps ticking afterwards.
    const atRest = nodeDatums(svgEl).map((n) => ({ x: n.x, y: n.y }));
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(nodeDatums(svgEl).map((n) => ({ x: n.x, y: n.y }))).toEqual(atRest);

    const simulation = simulations[simulations.length - 1];
    const stopSpy = vi.spyOn(simulation, 'stop');
    unmount();
    expect(stopSpy).toHaveBeenCalledTimes(1);
  });
});

describe('InterfaceMapGraph link labels', () => {
  beforeEach(() => {
    simulations.length = 0;
  });

  const labelOf = (svgEl: SVGSVGElement, linkId: string) => {
    const el = Array.from(svgEl.querySelectorAll('.link-labels text'))
      .find((candidate) => (candidate as any).__data__?.id === linkId);
    return el?.textContent ?? null;
  };

  it('shows the code by default, then the reference or the name as chosen', () => {
    const links: MapGraphLink[] = [
      { ...makeLink('if-1', 'p-1', 'p-2'), interfaceReference: 'REF-1', interfaceName: 'Orders sync' },
    ];
    const { container, rerender } = render(<InterfaceMapGraph nodes={PAIR_NODES} links={links} />);
    const svgEl = svgOf(container);
    expect(labelOf(svgEl, 'if-1')).toBe('IF-if-1');
    expect(svgEl.querySelector('path.hit title')?.textContent).toBe('Orders sync');

    rerender(<InterfaceMapGraph nodes={PAIR_NODES} links={links} linkLabelMode="reference" />);
    expect(labelOf(svgEl, 'if-1')).toBe('REF-1');

    rerender(<InterfaceMapGraph nodes={PAIR_NODES} links={links} linkLabelMode="name" />);
    expect(labelOf(svgEl, 'if-1')).toBe('Orders sync');
  });

  it('falls back on the reference, then the code, then the name, and never shows a UUID', () => {
    const nodes = [makeNode('f-1', 'Alpha'), makeNode('f-2', 'Beta')];
    const links: MapGraphLink[] = [
      // A blank code falls back on the reference.
      { ...makeLink('l-blank', 'f-1', 'f-2'), interfaceCode: '   ', interfaceReference: 'REF-1', interfaceName: 'Orders sync' },
      // No code and no reference: the name shows.
      { ...makeLink('l-nocode', 'f-2', 'f-1'), interfaceCode: null, interfaceReference: null, interfaceName: 'Orders sync' },
      // Nothing to show: an empty label. The UUID of the record never becomes one.
      { ...makeLink('l-empty', 'f-1', 'f-2'), interfaceDbId: '2f1e7a3c-0000-0000-0000-000000000001', interfaceCode: null, interfaceReference: '  ', interfaceName: null },
      // A blank name falls back on the reference, then the code.
      { ...makeLink('l-name', 'f-2', 'f-1'), interfaceCode: 'CODE-9', interfaceReference: 'REF-9', interfaceName: '  ' },
    ];
    const { container, rerender } = render(<InterfaceMapGraph nodes={nodes} links={links} />);
    const svgEl = svgOf(container);
    expect(labelOf(svgEl, 'l-blank')).toBe('REF-1');
    expect(labelOf(svgEl, 'l-nocode')).toBe('Orders sync');
    expect(labelOf(svgEl, 'l-empty')).toBe('');
    expect(svgEl.textContent).not.toContain('2f1e7a3c');

    rerender(<InterfaceMapGraph nodes={nodes} links={links} linkLabelMode="name" />);
    expect(labelOf(svgEl, 'l-name')).toBe('REF-9');
  });

  it('connects each parallel path to the diamond and rectangle in either direction and centres its own label', () => {
    const nodes = [makeNode('a', 'A'), makeNode('b', 'B', { isMiddleware: true, totalInterfaces: 15 })];
    const links = Array.from({ length: 15 }, (_, i) =>
      makeLink(String(i), i % 2 ? 'b' : 'a', i % 2 ? 'a' : 'b', { interfaceName: `Orders for site ${i}` }));
    const select = vi.fn();
    const props = { nodes, links, selectedLinkId: '4', onSelectLink: select, autoCenter: false };
    const { container, rerender } = render(<InterfaceMapGraph {...props} />);
    const svg = svgOf(container);
    const paths = Array.from(svg.querySelectorAll('path.visual'));
    const hits = Array.from(svg.querySelectorAll('path.hit'));
    expect(paths).toHaveLength(links.length);
    expect(hits).toHaveLength(links.length);
    const shape = () => paths.map(path => path.getAttribute('d'));
    const before = shape();
    const centres: Array<{ x: number; y: number }> = [];
    paths.forEach((path, i) => {
      const { source, target, __geom: geom } = (path as any).__data__;
      const [x1, y1, ax, ay, bx, by, x2, y2] = before[i]!.slice(1).split(/ L|,/).map(Number);
      for (const [node, x, y] of [[source, x1, y1], [target, x2, y2]]) {
        const dx = Math.abs(x - node.x);
        const dy = Math.abs(y - node.y);
        if (node.isMiddleware) expect(dx + dy).toBeCloseTo(node.box.width / Math.SQRT2);
        else {
          expect(Math.max(dx / 80, dy / 25)).toBeCloseTo(1);
          expect(dx <= 72 || dy <= 17).toBe(true);
        }
      }
      expect(geom.labelX).toBeCloseTo((ax + bx) / 2);
      expect(geom.labelY).toBeCloseTo((ay + by) / 2);
      for (const point of centres) expect(Math.hypot(geom.labelX - point.x, geom.labelY - point.y)).toBeGreaterThan(13);
      centres.push({ x: geom.labelX, y: geom.labelY });
      expect(hits[i].getAttribute('d')).toEqual(before[i]);
      fireEvent.click(hits[i]);
      expect(select).toHaveBeenLastCalledWith(links[i].id);
    });
    rerender(<InterfaceMapGraph {...props} linkLabelMode="name" />);
    expect(labelOf(svg, '4')).toBe('Orders for site 4');
    expect(svg.querySelector('.nodes + .link-labels text')?.textContent).toBe('Orders for site 4');
    rerender(<InterfaceMapGraph {...props} selectedLinkId={null} />);
    expect(svg.querySelector('.nodes + .link-labels text')).toBeNull();
    expect(svg.querySelectorAll('.link-labels text')).toHaveLength(15);
    expect(shape()).toEqual(before);
    expect(simulations).toHaveLength(1);
  });

  it('keeps the arrow outside closely placed rectangles and reserves the actual gap for text', () => {
    let controls!: GraphControlsApi;
    const { container } = render(<InterfaceMapGraph frozen nodes={PAIR_NODES} links={PAIR_LINKS}
      onRegisterGraphControls={api => { controls = api; }} />);
    const path = svgOf(container).querySelector('path.visual')!;
    const link = (path as any).__data__;
    Object.assign(link.source, { x: 0, y: 0 });
    Object.assign(link.target, { x: 200, y: 0 });
    controls.snapToGrid(50);
    const xs = path.getAttribute('d')!.slice(1).split(' L').map(pair => Number(pair.split(',')[0]));
    expect(xs[0]).toBe(80);
    expect(xs[xs.length - 1]).toBe(120);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(link.__geom.labelWidth).toBeLessThanOrEqual(40);
    expect(link.__geom.labelX).toBe(100);
    link.target.x = 165;
    controls.snapToGrid(5);
    expect(link.__geom.labelWidth).toBe(0);
    expect(labelOf(svgOf(container), 'if-1')).toBe('');
  });

  it('keeps the instance visible for long names with the full label available', () => {
    const name = 'Daily order transmission '.repeat(7).trim();
    const links = [makeLink('if-1', 'p-1', 'p-2', { interfaceName: name, labelDetail: 'Site 15 · Load' })];
    const { container } = render(<InterfaceMapGraph nodes={PAIR_NODES} links={links} linkLabelMode="name" />);
    const label = svgOf(container).querySelector('.link-labels text')!;
    expect(label.textContent).toMatch(/^Daily order.*….*Site 15 · Load$/);
    expect(label.getAttribute('aria-label')).toBe(name + ' · Site 15 · Load');
  });

  it('serializes the chosen label and background as valid SVG for both exports', async () => {
    const theme = createAppTheme('dark');
    const links = [makeLink('if-1', 'p-1', 'p-2', { interfaceName: 'Orders & returns' })];
    let controls!: GraphControlsApi;
    const { container } = render(
      <ThemeProvider theme={theme}>
        <InterfaceMapGraph nodes={PAIR_NODES} links={links} linkLabelMode="name" onRegisterGraphControls={api => { controls = api; }} />
      </ThemeProvider>,
    );
    const serializer = vi.spyOn(XMLSerializer.prototype, 'serializeToString');
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const original = window.URL;
    vi.stubGlobal('URL', class extends original {
      static createObjectURL() { return 'blob:map'; }
      static revokeObjectURL() {}
    });
    try {
      controls.exportSvg();
      Object.defineProperty(svgOf(container).querySelector('g')!, 'getBBox', {
        value: () => ({ x: 0, y: 0, width: 10000, height: 20000 }),
      });
      // No drawing context here: the export says so to its caller, once the drawing is serialized.
      await expect(controls.exportPng()).rejects.toThrow('No drawing context');
      const imageCanvas = canvas.mock.instances[0] as unknown as HTMLCanvasElement;
      expect(imageCanvas.height).toBeLessThanOrEqual(8192);
      expect(imageCanvas.height * imageCanvas.width).toBeLessThanOrEqual(16_000_000);
      expect(serializer.mock.results).toHaveLength(2);
      for (const result of serializer.mock.results) {
        const image = new DOMParser().parseFromString(result.value, 'image/svg+xml');
        expect(image.documentElement.nodeName).toBe('svg');
        expect(image.documentElement.lastElementChild?.textContent).toBe(formatDocumentDate(new Date(), 'en'));
        expect(image.documentElement.getAttribute('font-family')).toBe('sans-serif');
        expect(image.querySelector('marker#arrow-normal')).toBeTruthy();
        expect(image.querySelector('path.visual')?.getAttribute('marker-end')).toBe('url(#arrow-normal)');
        expect(image.querySelector('.link-labels text')?.textContent).toBe('Orders & returns');
        expect(image.documentElement.firstElementChild?.getAttribute('fill')).toBe(theme.palette.background.default);
      }
    } finally {
      vi.stubGlobal('URL', original);
      serializer.mockRestore();
      canvas.mockRestore();
      click.mockRestore();
    }
  });

  it('changes the labels without rebuilding the simulation or moving the view', () => {
    const links: MapGraphLink[] = [
      { ...makeLink('if-s1', 'solo-1', 'solo-2'), interfaceReference: 'REF-1', interfaceName: 'Orders sync' },
    ];
    const { container, rerender } = render(
      <InterfaceMapGraph nodes={SMALL_NODES} links={links} selectedNodeId="solo-1" autoCenter={false} />,
    );
    const svgEl = svgOf(container);
    const before = d3.zoomTransform(svgEl);
    const buildsBefore = simulations.length;

    rerender(
      <InterfaceMapGraph nodes={SMALL_NODES} links={links} selectedNodeId="solo-1" autoCenter={false} linkLabelMode="reference" />,
    );

    // No new build, no move: the labels are repainted where they are, and what the person
    // chose in the view (zoom, pan) survives the change.
    expect(simulations.length).toBe(buildsBefore);
    const after = d3.zoomTransform(svgEl);
    expect({ k: after.k, x: after.x, y: after.y }).toEqual({ k: before.k, x: before.x, y: before.y });
    expect(labelOf(svgEl, 'if-s1')).toBe('REF-1');
    // The selection keeps its highlight through the change.
    expect(svgEl.querySelector('[data-node-id="solo-1"] rect')?.getAttribute('stroke-width')).toBe('3');
    expect(svgEl.querySelector('[data-node-id="solo-2"] rect')?.getAttribute('stroke-width')).toBe('1');
  });
});

describe('InterfaceMapGraph selection', () => {
  // One source delivers two targets through a relay, which also serves another route.
  const nodes = [makeNode('src', 'Source'), makeNode('relay', 'Relay', { isMiddleware: true }), makeNode('one', 'One'), makeNode('two', 'Two'), makeNode('other', 'Other')];
  const links = [
    makeLink('in', 'src', 'relay', { paths: ['i:0', 'i:1'] }),
    makeLink('out-1', 'relay', 'one', { paths: ['i:0'] }),
    makeLink('out-2', 'relay', 'two', { paths: ['i:1'] }),
    makeLink('aside', 'other', 'relay', { paths: ['j:0'] }),
  ];
  const map = (selected: string | null) => (
    <InterfaceMapGraph nodes={nodes} links={links} selectedLinkId={selected} autoCenter={false} />
  );
  const highlighted = (svgEl: SVGSVGElement) => {
    const ids = (selector: string) => Array.from(svgEl.querySelectorAll(selector)).map((el) => (el as any).__data__.id).sort();
    const on = ids('.links path.visual[marker-end="url(#arrow-selected)"]');
    // Their labels stand above the nodes, the others below.
    expect(ids('.nodes ~ .link-labels text')).toEqual(on);
    return on;
  };

  it('highlights the whole route of a link through the steps it crosses, from its source to its target', () => {
    const { container, rerender } = render(map('out-1'));
    const svgEl = svgOf(container);
    expect(highlighted(svgEl)).toEqual(['in', 'out-1']);
    rerender(map('in'));
    expect(highlighted(svgEl)).toEqual(['in', 'out-1', 'out-2']);
    rerender(map('aside'));
    expect(highlighted(svgEl)).toEqual(['aside']);
    rerender(map(null));
    expect(highlighted(svgEl)).toEqual([]);
    expect(svgEl.querySelectorAll('.link-labels text')).toHaveLength(4);
  });

  it('highlights every link of the interface of the chosen one, which is drawn thicker', () => {
    const own = [makeLink('a', 'src', 'one', { whole: 'i' }), makeLink('b', 'src', 'two', { whole: 'i' }), makeLink('c', 'src', 'other', { whole: 'j' })];
    const { container } = render(<InterfaceMapGraph nodes={nodes} links={own} selectedLinkId="a" autoCenter={false} />);
    const svgEl = svgOf(container);
    expect(highlighted(svgEl)).toEqual(['a', 'b']);
    const widths = Array.from(svgEl.querySelectorAll('.links path.visual')).map((el) => [(el as any).__data__.id, el.getAttribute('stroke-width')]);
    expect(Object.fromEntries(widths)).toEqual({ a: '3', b: '2', c: '1.5' });
  });

  it('brings the whole route in view on a map too large to read at once', () => {
    const others = Array.from({ length: 60 }, (_, i) => makeNode(`far-${i}`, `Far ${i}`));
    const all = [...nodes, ...others];
    const more = [...links, ...others.map((node, i) => makeLink(`far-${i}`, i % 2 ? 'other' : 'src', node.id))];
    const big = (selected: string | null) => <InterfaceMapGraph nodes={all} links={more} selectedLinkId={selected} />;
    const { container, rerender } = render(big(null));
    const svgEl = svgOf(container);
    const whole = d3.zoomTransform(svgEl);
    expect(whole.k).toBeLessThan(0.5);
    rerender(big('out-1'));
    const t = d3.zoomTransform(svgEl);
    expect(t.k).toBeGreaterThan(whole.k);
    for (const nodeId of ['src', 'relay', 'one']) {
      const { x, y, box } = (svgEl.querySelector(`[data-node-id="${nodeId}"]`) as any).__data__;
      expect(t.applyX(x - box.width / 2)).toBeGreaterThanOrEqual(0);
      expect(t.applyX(x + box.width / 2)).toBeLessThanOrEqual(WIDTH);
      expect(t.applyY(y - box.height / 2)).toBeGreaterThanOrEqual(0);
      expect(t.applyY(y + box.height / 2)).toBeLessThanOrEqual(HEIGHT);
    }
    rerender(big(null));
    expect(d3.zoomTransform(svgEl).k).toBe(whole.k);
  });

  it('keeps the boxes off the links that are not theirs', () => {
    // A hub and its spokes, two of them joined: drawn from the first start alone, a link goes behind a box.
    const spokes = Array.from({ length: 9 }, (_, i) => makeNode(`s${i}`, `Spoke ${i}`));
    const joined = [...spokes.map((spoke, i) => makeLink(`h${i}`, 'hub', spoke.id)), makeLink('j1', 's0', 's5'), makeLink('j2', 's2', 's7'), makeLink('j3', 's1', 's8')];
    const { container } = render(<InterfaceMapGraph nodes={[makeNode('hub', 'Hub'), ...spokes]} links={joined} autoCenter={false} />);
    const boxes = Array.from(container.querySelectorAll('.nodes > g')).map((el) => (el as any).__data__);
    const behind = Array.from(container.querySelectorAll('.links path.visual')).flatMap((el) => {
      const { source, target } = (el as any).__data__;
      const points = Array.from({ length: 101 }, (_, i) => [source.x + (target.x - source.x) * i / 100, source.y + (target.y - source.y) * i / 100]);
      return boxes.filter((box) => box !== source && box !== target
        && points.some(([x, y]) => Math.abs(x - box.x) < box.box.width / 2 && Math.abs(y - box.y) < box.box.height / 2)).map((box) => `${source.id}>${target.id} behind ${box.id}`);
    });
    expect(behind).toEqual([]);
  });

  it('cuts a name its box cannot hold, and says it whole on hover', () => {
    const length = vi.fn(function (this: SVGTextElement) { return (this.textContent ?? '').length * 8; });
    Object.defineProperty(SVGElement.prototype, 'getComputedTextLength', { configurable: true, value: length });
    try {
      const name = 'Order management on the mainframe';
      const { container } = render(<InterfaceMapGraph nodes={[makeNode('long', name, { detail: 'Prod · Second site · all companies' }), makeNode('short', 'Billing', { detail: 'Prod' })]} links={[]} autoCenter={false} />);
      const text = (nodeId: string) => container.querySelector(`[data-node-id="${nodeId}"] text.node-name`)!.textContent!;
      expect(text('long')).toMatch(/^Order management.*…$/);
      expect(text('long').length * 8).toBeLessThanOrEqual(144);
      expect(container.querySelector('[data-node-id="long"] text.node-count')?.textContent).toMatch(/^Prod · Second.*…$/);
      expect(container.querySelector('[data-node-id="long"] title')?.textContent).toBe(`${name}\nProd · Second site · all companies`);
      expect(text('short')).toBe('Billing');
      expect(container.querySelector('[data-node-id="short"] title')).toBeNull();
    } finally {
      delete (SVGElement.prototype as any).getComputedTextLength;
    }
  });
});

describe('InterfaceMapGraph theme', () => {
  beforeEach(() => {
    simulations.length = 0;
  });

  it('keeps the highlight of a selection that survives a rebuild', () => {
    const nodes = [makeNode('h-1', 'Alpha'), makeNode('h-2', 'Beta'), makeNode('h-3', 'Gamma')];
    const links = [makeLink('lh-1', 'h-1', 'h-2'), makeLink('lh-2', 'h-2', 'h-3')];
    const { container, rerender } = render(
      <InterfaceMapGraph nodes={nodes} links={links} selectedNodeId="h-2" selectedLinkId="lh-1" autoCenter={false} />,
    );
    const svgEl = svgOf(container);
    const buildsBefore = simulations.length;

    expect(svgEl.querySelector('[data-node-id="h-2"] rect')?.getAttribute('stroke-width')).toBe('3');
    expect(svgEl.querySelector('[data-node-id="h-1"] rect')?.getAttribute('stroke-width')).toBe('1');

    // A data refresh under the person: new arrays, a new build, the same selection. The
    // selection effect does not run on a rebuild (its dependencies did not change), so the
    // build itself has to paint the highlight it finds in the selection.
    rerender(
      <InterfaceMapGraph
        nodes={nodes.map((n) => ({ ...n }))}
        links={links.map((l) => ({ ...l }))}
        selectedNodeId="h-2"
        selectedLinkId="lh-1"
        autoCenter={false}
      />,
    );

    expect(simulations.length).toBe(buildsBefore + 1);
    expect(svgEl.querySelector('[data-node-id="h-2"] rect')?.getAttribute('stroke-width')).toBe('3');
    expect(svgEl.querySelector('[data-node-id="h-1"] rect')?.getAttribute('stroke-width')).toBe('1');
    const linkPath = Array.from(svgEl.querySelectorAll('.links path.visual'))
      .find((el) => (el as any).__data__?.id === 'lh-1');
    expect(linkPath?.getAttribute('stroke-width')).toBe('3');
    expect(linkPath?.getAttribute('marker-end')).toBe('url(#arrow-selected)');
  });

  it('paints the theme it is under, light and dark, without rebuilding', () => {
    const lightTheme = createAppTheme('light');
    const darkTheme = createAppTheme('dark');
    const nodes = [
      makeNode('t-1', 'Alpha', { totalInterfaces: 2 }),
      makeNode('t-mw', 'Broker', { isMiddleware: true, totalInterfaces: 4 }),
    ];
    const links = [makeLink('lt-1', 't-1', 't-mw')];
    const { container, rerender } = render(
      <ThemeProvider theme={lightTheme}>
        <InterfaceMapGraph nodes={nodes} links={links} autoCenter={false} />
      </ThemeProvider>,
    );
    const svgEl = svgOf(container);
    const buildsBefore = simulations.length;

    const appRect = () => svgEl.querySelector('[data-node-id="t-1"] rect');
    const mwRect = () => svgEl.querySelector('[data-node-id="t-mw"] rect');
    const appName = () => svgEl.querySelector('[data-node-id="t-1"] text.node-name');
    const appCount = () => svgEl.querySelector('[data-node-id="t-1"] text.node-count');
    const mwName = () => svgEl.querySelector('[data-node-id="t-mw"] text.node-name');
    const linkPath = () => svgEl.querySelector('.links path.visual');
    const labelText = () => svgEl.querySelector('.link-labels text');
    const arrow = () => svgEl.querySelector('marker#arrow-normal path');

    // Light: the kanap tokens, the same ones the rest of the app paints with.
    expect(appRect()?.getAttribute('fill')).toBe('#FFFFFF');
    expect(appRect()?.getAttribute('stroke')).toBe('#D1D5DB');
    expect(mwRect()?.getAttribute('fill')).toBe('#F0FDF4');
    expect(mwRect()?.getAttribute('stroke')).toBe('#15803D');
    expect(appName()?.getAttribute('fill')).toBe('#111827');
    expect(appCount()?.getAttribute('fill')).toBe('#6C7482');
    expect(mwName()?.getAttribute('fill')).toBe('#15803D');
    expect(linkPath()?.getAttribute('stroke')).toBe('#6C7482');
    expect(labelText()?.getAttribute('fill')).toBe('#111827');
    expect(labelText()?.getAttribute('stroke')).toBe('#FAFAFA');
    expect(arrow()?.getAttribute('fill')).toBe('#6C7482');

    rerender(
      <ThemeProvider theme={darkTheme}>
        <InterfaceMapGraph nodes={nodes} links={links} autoCenter={false} />
      </ThemeProvider>,
    );

    // Dark: the reported defect was the map's white background in dark mode. The same
    // drawing, painted with the dark tokens.
    expect(appRect()?.getAttribute('fill')).toBe('#181A20');
    expect(appRect()?.getAttribute('stroke')).toBe('rgba(255,255,255,0.16)');
    expect(mwRect()?.getAttribute('fill')).toBe('rgba(34,197,94,0.12)');
    expect(mwRect()?.getAttribute('stroke')).toBe('#4ADE80');
    expect(appName()?.getAttribute('fill')).toBe('#E5E7EB');
    expect(appCount()?.getAttribute('fill')).toBe('#818895');
    expect(mwName()?.getAttribute('fill')).toBe('#4ADE80');
    expect(linkPath()?.getAttribute('stroke')).toBe('#818895');
    expect(labelText()?.getAttribute('fill')).toBe('#E5E7EB');
    expect(labelText()?.getAttribute('stroke')).toBe('#0F1117');
    expect(arrow()?.getAttribute('fill')).toBe('#818895');

    // A theme change repaints in place: no rebuild, the view stays where the person left it.
    expect(simulations.length).toBe(buildsBefore);
  });
});
