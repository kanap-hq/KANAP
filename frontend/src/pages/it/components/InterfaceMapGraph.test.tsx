import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as d3 from 'd3';

import InterfaceMapGraph, { MapGraphLink, MapGraphNode } from './InterfaceMapGraph';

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
  bindingsCount: 1,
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
  });
});