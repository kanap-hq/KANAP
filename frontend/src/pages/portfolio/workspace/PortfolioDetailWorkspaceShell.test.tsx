import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog } from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import { clearCreationFieldFocus } from '../../../components/workspace/creation/creationFieldFocus';
import CreationActions from '../../../components/workspace/creation/CreationActions';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
vi.mock('../../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
const historyMounts = vi.hoisted(() => ({ count: 0 }));
vi.mock('../../../components/history/RecordHistory', () => ({
  default: ({ table, recordId }: { table: string; recordId: string }) => {
    historyMounts.count += 1;
    return `${table}:${recordId}:${historyMounts.count}`;
  },
}));

import PortfolioDetailWorkspaceShell from './PortfolioDetailWorkspaceShell';
import DateEUField from '../../../components/fields/DateEUField';
import { PropertyRow } from '../../../components/design/PropertyRow';

function renderShell(extra: Partial<React.ComponentProps<typeof PortfolioDetailWorkspaceShell>> = {}) {
  const { children = <div>content</div>, ...rest } = extra;
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <PortfolioDetailWorkspaceShell
        activeTab="overview"
        tabs={[{ key: 'overview', label: 'Overview' }]}
        onTabChange={() => undefined}
        drawerStorageKey="kanap.test.drawerOpen"
        backLabel="Back"
        onBack={() => undefined}
        title="Title"
        titleFallback="Untitled"
        {...rest}
      >
        {children}
      </PortfolioDetailWorkspaceShell>
    </ThemeProvider>,
  );
}

describe('PortfolioDetailWorkspaceShell', () => {
  it('draws the Properties tab and drawer when properties are given', () => {
    renderShell({ properties: <div>drawer fields</div> });
    expect(screen.getByRole('button', { name: 'workspace.closeProperties' })).toBeInTheDocument();
    expect(screen.getByRole('complementary')).toHaveTextContent('drawer fields');
    expect(screen.getByText('content')).toBeInTheDocument();
  });

  it('says the record is read only when the person cannot change it', () => {
    const { unmount } = renderShell({ readOnly: true });
    expect(screen.getByText('common:labels.readOnly')).toBeTruthy();
    unmount();
    renderShell();
    expect(screen.queryByText('common:labels.readOnly')).toBeNull();
  });

  it('draws neither the tab nor the drawer without properties', () => {
    renderShell({ isCreate: true });
    expect(screen.queryByRole('button', { name: /workspace\.(open|close)Properties/ })).toBeNull();
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.getByText('content')).toBeInTheDocument();
  });

  // The drawer and its tab rise beside the tab row; with a single tab there is no tab row and they
  // would cover the title row and its actions (the Delete button).
  it('lifts the drawer and its tab beside the tab row when there is one', () => {
    renderShell({
      tabs: [{ key: 'overview', label: 'Overview' }, { key: 'budget', label: 'Budget' }],
      properties: <div>drawer fields</div>,
    });
    expect(screen.getByRole('tab', { name: 'Budget' })).toBeInTheDocument();
    expect(screen.getByRole('complementary')).toHaveStyle({ marginTop: '-48px', height: 'calc(100% + 48px)' });
    expect(screen.getByRole('button', { name: 'workspace.closeProperties' })).toHaveStyle({ top: '-48px' });
  });

  // At 1280px the open drawer's handle covered the last tab ("Historiq"): the row keeps the
  // drawer and handle width free (280 + 26 - 32 of title padding + 8 of gap), and only while open.
  it('keeps the open drawer width free beside the tab row', () => {
    renderShell({
      tabs: [{ key: 'overview', label: 'Overview' }, { key: 'history', label: 'History' }],
      properties: <div>drawer fields</div>,
      initialDrawerOpen: true,
      drawerStorageKey: 'kanap.test.tabRowReserve',
    });
    const row = screen.getByTestId('workspace-tab-row');
    expect(row).toContainElement(screen.getByRole('tab', { name: 'History' }));
    expect(row).toHaveStyle({ marginRight: '282px' });

    fireEvent.click(screen.getByRole('button', { name: 'workspace.closeProperties' }));
    expect(row).toHaveStyle({ marginRight: '0px' });
  });

  it('starts the drawer and its tab at the content top without a tab row', () => {
    renderShell({ properties: <div>drawer fields</div>, actions: <button type="button">Delete</button> });
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByRole('complementary')).toHaveStyle({ marginTop: '0px', height: 'calc(100% + 0px)' });
    expect(screen.getByRole('button', { name: 'workspace.closeProperties' })).toHaveStyle({ top: '0px' });
  });

  // The row's width decides, not the window's: beside a side navigation a window of 600px leaves
  // the title too little room, and the actions (the "…" menu) covered it.
  it('keeps room for the title and wraps the actions under it when the row is too narrow', () => {
    renderShell({ actions: <button type="button">More actions</button> });
    const titleColumn = screen.getByRole('heading', { level: 1 }).parentElement as HTMLElement;
    const row = titleColumn.parentElement as HTMLElement;
    const actions = screen.getByRole('button', { name: 'More actions' }).parentElement as HTMLElement;

    expect(row).toHaveStyle({ display: 'flex', flexWrap: 'wrap' });
    expect(titleColumn).toHaveStyle({ flexGrow: '1', flexShrink: '1', flexBasis: '280px', minWidth: '0' });
    expect(actions.parentElement).toBe(row);
    expect(actions).toHaveStyle({ flexShrink: '0', maxWidth: '100%' });
  });

  // A failed create used to render its banner above the shell, so the title and the Create button jumped down.
  it('renders a notice under the title row, so the header and the Create button stay above it', () => {
    renderShell({
      notices: <div role="alert">Could not create</div>,
      actions: <button type="button">Create</button>,
      tabs: [{ key: 'overview', label: 'Overview' }, { key: 'budget', label: 'Budget' }],
    });
    const title = screen.getByRole('heading', { level: 1 });
    const titleRow = title.parentElement!.parentElement as HTMLElement;
    const notice = screen.getByRole('alert');
    const slot = screen.getByTestId('workspace-notices');

    expect(titleRow).toContainElement(screen.getByRole('button', { name: 'Create' }));
    expect(slot).toContainElement(notice);
    expect(titleRow.nextElementSibling).toBe(slot);
    expect(screen.getByRole('button', { name: 'Back' }).compareDocumentPosition(titleRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(notice.compareDocumentPosition(screen.getByRole('tab', { name: 'Budget' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // "Saving…" beside the actions took their width: the metadata went to a second line and the page
  // moved down, then up.
  it('says the save state and a change made elsewhere in the top bar, never in the title row', () => {
    const { rerender } = renderShell({
      saveStatus: 'saving',
      statusNotice: <span>Changed by Marie</span>,
      metadata: <span>Owner</span>,
      actions: <button type="button">Share</button>,
    });
    const topbar = screen.getByRole('banner');
    const status = screen.getByRole('status');
    const titleRow = screen.getByRole('heading', { level: 1 }).parentElement!.parentElement as HTMLElement;

    expect(status).toHaveTextContent('common:status.saving');
    expect(topbar).toContainElement(status);
    expect(topbar).toContainElement(screen.getByText('Changed by Marie'));
    expect(titleRow).not.toContainElement(status);
    // The notice ends the bar, so the save state's reserved width never leaves a gap after it.
    expect(status.compareDocumentPosition(screen.getByText('Changed by Marie')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    rerender(
      <ThemeProvider theme={createAppTheme('light')}>
        <PortfolioDetailWorkspaceShell
          activeTab="overview"
          tabs={[{ key: 'overview', label: 'Overview' }]}
          onTabChange={() => undefined}
          drawerStorageKey="kanap.test.drawerOpen"
          backLabel="Back"
          onBack={() => undefined}
          title="Title"
          titleFallback="Untitled"
          saveStatus="idle"
        >
          <div>content</div>
        </PortfolioDetailWorkspaceShell>
      </ThemeProvider>,
    );
    // Said or not, the element stays, live and empty.
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
  });

  it('keeps the top bar line at the height of the navigation chip, with or without it', () => {
    renderShell();
    expect(screen.getByTestId('workspace-topbar-status')).toHaveStyle({ height: '30px', gridColumn: '3' });
    expect(screen.queryByRole('status')).toBeNull();
  });
});

// Every breakpoint query answers `matches`: true renders the below-md (mobile) branch.
function stubMatchMedia(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
}

function contentColumn() {
  const column = screen.getByText('content').parentElement as HTMLElement;
  return { column, body: column.parentElement as HTMLElement };
}

describe('PortfolioDetailWorkspaceShell scrolling', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('on desktop, the content column is the bounded scroller Layout focuses', () => {
    stubMatchMedia(false);
    renderShell({ properties: <div>drawer fields</div> });
    const { column, body } = contentColumn();

    expect(column).toHaveAttribute('data-primary-scroll');
    expect(column).toHaveAttribute('tabindex', '-1');
    expect(getComputedStyle(column).overflow).toBe('auto');
    expect(getComputedStyle(body).flexDirection).toBe('row');
  });

  it('below md, content and properties take their natural height and the page scrolls', () => {
    stubMatchMedia(true);
    renderShell({ properties: <div>drawer fields</div> });
    const { column, body } = contentColumn();

    expect(column).not.toHaveAttribute('data-primary-scroll');
    expect(column).not.toHaveAttribute('tabindex');
    expect(getComputedStyle(column).overflow).toBe('visible');
    expect(getComputedStyle(column).flex).toMatch(/^none|^0 0 auto/);
    expect(getComputedStyle(body).overflow).toBe('visible');
    expect(getComputedStyle(body).flexDirection).toBe('column');
    // Below md the properties are forced open and stack under the content.
    expect(body).toContainElement(screen.getByRole('complementary'));
  });
});

function stubLocalStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => store.clear(),
  };
  vi.stubGlobal('localStorage', storage);
  return store;
}

function setWindowWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true });
}

// The panel can be too narrow for the options of its lists (fried, 20/11): its left edge widens it,
// from 280px to 520px, the content column keeping 480px, and each family of records keeps its width.
describe('PortfolioDetailWorkspaceShell panel width', () => {
  const twoTabs = [{ key: 'overview', label: 'Overview' }, { key: 'history', label: 'History' }];
  const panelEdge = () => screen.getByRole('separator', { name: 'workspace.resizeProperties' });
  const panel = () => screen.getByRole('complementary');

  afterEach(() => {
    vi.unstubAllGlobals();
    setWindowWidth(1024);
  });

  it('widens the panel and the tab row reserve as its edge is dragged, and keeps the width for the family', () => {
    stubMatchMedia(false);
    setWindowWidth(1400);
    const store = stubLocalStorage();
    renderShell({ tabs: twoTabs, properties: <div>drawer fields</div>, drawerStorageKey: 'kanap.budget.drawerOpen' });

    expect(panel()).toHaveStyle({ width: '280px' });
    expect(panelEdge()).toHaveAttribute('aria-orientation', 'vertical');
    expect(panelEdge()).toHaveAttribute('aria-valuenow', '280');
    fireEvent.pointerDown(panelEdge(), { button: 0, pointerId: 1, clientX: 1000 });
    fireEvent.pointerMove(panelEdge(), { pointerId: 1, clientX: 900 });
    fireEvent.pointerUp(panelEdge(), { pointerId: 1, clientX: 900 });

    expect(panel()).toHaveStyle({ width: '380px' });
    expect(panelEdge()).toHaveAttribute('aria-valuenow', '380');
    expect(screen.getByTestId('workspace-tab-row')).toHaveStyle({ marginRight: '382px' });
    expect(store.get('kanap.budget.drawerWidth')).toBe('380');
    expect(store.get('kanap.budget.drawerOpen')).toBe('true');
  });

  it('stays between 280px and 520px', () => {
    stubMatchMedia(false);
    setWindowWidth(1600);
    stubLocalStorage();
    renderShell({ properties: <div>drawer fields</div> });

    fireEvent.pointerDown(panelEdge(), { button: 0, pointerId: 1, clientX: 1000 });
    fireEvent.pointerMove(panelEdge(), { pointerId: 1, clientX: 400 });
    expect(panel()).toHaveStyle({ width: '520px' });
    fireEvent.pointerMove(panelEdge(), { pointerId: 1, clientX: 1200 });
    expect(panel()).toHaveStyle({ width: '280px' });
    expect(panelEdge()).toHaveAttribute('aria-valuemin', '280');
    expect(panelEdge()).toHaveAttribute('aria-valuemax', '520');
  });

  it('leaves the content column 480px, and follows the window', () => {
    stubMatchMedia(false);
    setWindowWidth(900);
    stubLocalStorage({ 'kanap.test.drawerWidth': '500' });
    renderShell({ properties: <div>drawer fields</div> });

    // A 900px row: the panel stops at 420px and the stored 500px waits for room.
    expect(panel()).toHaveStyle({ width: '420px' });
    expect(panelEdge()).toHaveAttribute('aria-valuemax', '420');
    act(() => {
      setWindowWidth(1400);
      window.dispatchEvent(new Event('resize'));
    });
    expect(panel()).toHaveStyle({ width: '500px' });
  });

  it('comes back to 280px on a double-click of its edge', () => {
    stubMatchMedia(false);
    setWindowWidth(1400);
    const store = stubLocalStorage({ 'kanap.test.drawerWidth': '450' });
    renderShell({ properties: <div>drawer fields</div> });

    expect(panel()).toHaveStyle({ width: '450px' });
    fireEvent.doubleClick(panelEdge());
    expect(panel()).toHaveStyle({ width: '280px' });
    expect(store.get('kanap.test.drawerWidth')).toBe('280');
  });

  it('leaves the record in place while a window is open over it', () => {
    stubMatchMedia(false);
    stubLocalStorage();
    const onNext = vi.fn();
    renderShell({
      nav: { currentIndex: 1, totalCount: 3, hasPrev: true, hasNext: true, onPrev: vi.fn(), onNext, previousLabel: 'Previous', nextLabel: 'Next' },
    });
    const dialog = render(<Dialog open><button type="button">In the window</button></Dialog>);
    fireEvent.keyDown(document.body, { key: 'k' });
    expect(onNext).not.toHaveBeenCalled();
    dialog.unmount();
    fireEvent.keyDown(document.body, { key: 'k' });
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('moves with the arrow keys and comes back with Enter, without leaving the record', () => {
    stubMatchMedia(false);
    setWindowWidth(1400);
    stubLocalStorage();
    const onPrev = vi.fn();
    const onNext = vi.fn();
    renderShell({
      properties: <div>drawer fields</div>,
      nav: { currentIndex: 2, totalCount: 3, hasPrev: true, hasNext: true, onPrev, onNext, previousLabel: 'Previous', nextLabel: 'Next' },
    });

    panelEdge().focus();
    fireEvent.keyDown(panelEdge(), { key: 'ArrowLeft' });
    fireEvent.keyDown(panelEdge(), { key: 'ArrowLeft' });
    expect(panel()).toHaveStyle({ width: '312px' });
    fireEvent.keyDown(panelEdge(), { key: 'ArrowRight' });
    expect(panel()).toHaveStyle({ width: '296px' });
    fireEvent.keyDown(panelEdge(), { key: 'Enter' });
    expect(panel()).toHaveStyle({ width: '280px' });
    expect(onPrev).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
  });

  it('resizes the panel of a record being created too', () => {
    stubMatchMedia(false);
    setWindowWidth(1400);
    stubLocalStorage({ 'kanap.test.drawerOpen': 'false' });
    renderShell({ tabs: twoTabs, properties: <div>drawer fields</div>, forceDrawerOpen: true, isCreate: true });

    fireEvent.keyDown(panelEdge(), { key: 'ArrowLeft' });
    expect(panel()).toHaveStyle({ width: '296px' });
    expect(screen.getByTestId('workspace-tab-row')).toHaveStyle({ marginRight: '298px' });
  });

  it('draws no edge to drag below md, and keeps the stored width for a wide screen', () => {
    stubMatchMedia(true);
    const store = stubLocalStorage({ 'kanap.test.drawerWidth': '450' });
    renderShell({ tabs: twoTabs, properties: <div>drawer fields</div> });

    expect(screen.queryByRole('separator')).toBeNull();
    expect(panel()).toHaveStyle({ width: '100%' });
    expect(screen.getByTestId('workspace-tab-row')).toHaveStyle({ marginRight: '0px' });
    expect(store.get('kanap.test.drawerWidth')).toBe('450');
  });

  it('draws no edge while the panel is closed', () => {
    stubMatchMedia(false);
    stubLocalStorage({ 'kanap.test.drawerOpen': 'false', 'kanap.test.drawerWidth': '450' });
    renderShell({ tabs: twoTabs, properties: <div>drawer fields</div> });

    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.queryByRole('separator')).toBeNull();
  });
});

// The document page (`breadcrumb`): the bar alone stays in place, the rest scrolls with the text.
describe('PortfolioDetailWorkspaceShell document page', () => {
  const page = {
    breadcrumb: <nav aria-label="Breadcrumb"><a href="/knowledge">Knowledge</a></nav>,
    tabs: [{ key: 'overview', label: 'Document' }, { key: 'history', label: 'History' }],
    metadata: <span>Published</span>,
    notices: <div role="alert">Locked</div>,
    actions: <button type="button">Edit</button>,
    properties: <div>drawer fields</div>,
    drawerStorageKey: 'kanap.page.drawerOpen',
  };

  afterEach(() => { vi.unstubAllGlobals(); });

  it('puts the breadcrumb in place of the way back and the actions in the bar', () => {
    renderShell(page);
    const bar = screen.getByRole('banner');
    expect(bar).toContainElement(screen.getByRole('link', { name: 'Knowledge' }));
    expect(bar).toContainElement(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });

  it('scrolls the title, the metadata, the notices and the tabs with the content', () => {
    stubMatchMedia(false);
    renderShell(page);
    const scroller = screen.getByText('content').closest('[data-primary-scroll]') as HTMLElement;
    for (const part of [
      screen.getByRole('heading', { level: 1 }),
      screen.getByText('Published'),
      screen.getByRole('alert'),
      screen.getByRole('tab', { name: 'History' }),
    ]) expect(scroller).toContainElement(part);
    expect(scroller).not.toContainElement(screen.getByRole('banner'));
    expect(screen.getByText('content').parentElement).toHaveStyle({ maxWidth: '1100px' });
  });

  it('starts the panel and its tab under the bar, and leaves the tab row its full width', () => {
    stubMatchMedia(false);
    renderShell(page);
    expect(screen.getByRole('complementary')).toHaveStyle({ marginTop: '0px', height: 'calc(100% + 0px)' });
    expect(screen.getByRole('button', { name: 'workspace.closeProperties' })).toHaveStyle({ top: '0px' });
    expect(screen.getByTestId('workspace-tab-row')).toHaveStyle({ marginRight: '0px' });
  });

  it('keeps the panel, P and Escape of the other records', () => {
    stubMatchMedia(false);
    const store = stubLocalStorage();
    const onBack = vi.fn();
    renderShell({ ...page, onBack });
    fireEvent.keyDown(document.body, { key: 'p' });
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(store.get('kanap.page.drawerOpen')).toBe('false');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('lets the bar scroll with the whole page on a phone', () => {
    stubMatchMedia(true);
    renderShell(page);
    const bar = screen.getByRole('banner').parentElement!;
    expect(getComputedStyle(bar).position).not.toBe('sticky');
    // What stays in place in the content goes up to the scroller's edge, over its 16px padding.
    expect(getComputedStyle(bar.parentElement!).getPropertyValue('--page-sticky-top')).toBe('-16px');
    expect(screen.getByRole('complementary')).toHaveTextContent('drawer fields');
  });
});

// The actions sat 7px below the row top: about 10px under the title's centre, more beside the
// taller field of a title being typed. Their first line is now centred on the title line, and the
// title field keeps that line's height in every state.
describe('PortfolioDetailWorkspaceShell title row', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  function actionsBox() {
    return screen.getByRole('button', { name: 'Delete' }).parentElement as HTMLElement;
  }

  it('centres the first line of actions on the title line', () => {
    stubMatchMedia(false);
    renderShell({ actions: <button type="button">Delete</button> });
    const style = getComputedStyle(actionsBox());
    // One line of actions (34px) around the centre of a 22px * 1.3 title line, the box ending
    // where it always did (41px under the row top), so the tabs keep their place.
    expect(style.minHeight).toBe('34px');
    expect(style.alignItems).toBe('center');
    expect(parseFloat(style.marginTop)).toBeCloseTo((22 * 1.3 - 34) / 2, 5);
    expect(parseFloat(style.marginBottom)).toBeCloseTo(7 - (22 * 1.3 - 34) / 2, 5);
  });

  it('keeps the actions at the row top in the compact layout', () => {
    stubMatchMedia(true);
    renderShell({ actions: <button type="button">Delete</button> });
    const style = getComputedStyle(actionsBox());
    expect(parseFloat(style.marginTop || '0')).toBe(0);
    expect(parseFloat(style.marginBottom || '0')).toBe(0);
    expect(style.minHeight).not.toBe('34px');
  });
});

describe('PortfolioDetailWorkspaceShell Escape', () => {
  it('goes back on a plain Escape', () => {
    const onBack = vi.fn();
    renderShell({ onBack });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('waits, on the back arrow and on Escape, while the new record is being written', () => {
    const onBack = vi.fn();
    const view = renderShell({
      onBack,
      isCreate: true,
      actions: <CreationActions onCreate={() => undefined} onCancel={() => undefined} writing />,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onBack).not.toHaveBeenCalled();
    view.unmount();
    renderShell({
      onBack,
      isCreate: true,
      actions: <CreationActions onCreate={() => undefined} onCancel={() => undefined} />,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('leaves Escape to a list, a menu or a dialog it comes from', () => {
    const onBack = vi.fn();
    renderShell({ onBack, properties: <ul role="listbox"><li role="option">Finance</li></ul> });
    fireEvent.keyDown(screen.getByRole('option'), { key: 'Escape' });
    expect(onBack).not.toHaveBeenCalled();
  });

  it('ignores an Escape on the body while a menu or list is open elsewhere', () => {
    const onBack = vi.fn();
    renderShell({ onBack });
    const popup = document.createElement('div');
    popup.className = 'MuiPopper-root';
    document.body.appendChild(popup);
    try {
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(onBack).not.toHaveBeenCalled();
    } finally {
      popup.remove();
    }
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('ignores an Escape that arrives on the body just after a field or list was used', () => {
    const onBack = vi.fn();
    renderShell({ onBack, properties: <ul role="listbox"><li role="option">Finance</li></ul> });
    fireEvent.pointerDown(screen.getByRole('option'));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onBack).not.toHaveBeenCalled();
  });

  it('keeps an empty title open with the message when one is given', () => {
    const onTitleSave = vi.fn();
    renderShell({ canEditTitle: true, onTitleSave, titleRequiredMessage: 'The name is required' });
    fireEvent.click(screen.getByText('Title'));
    const input = screen.getByDisplayValue('Title');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('alert')).toHaveTextContent('The name is required');
    expect(screen.getByDisplayValue('')).toBeInTheDocument();
    expect(onTitleSave).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'New title' } });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onTitleSave).toHaveBeenCalledWith('New title');
  });

  it('hides a title error while a non-empty title is typed', () => {
    const onTitleDraftChange = vi.fn();
    renderShell({
      canEditTitle: true,
      title: '',
      titleFallback: 'New incident',
      titleError: 'Title is required',
      onTitleDraftChange,
    });
    expect(screen.getByText('Title is required')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.editTitle' }));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Out' } });
    expect(screen.queryByText('Title is required')).toBeNull();
    expect(onTitleDraftChange).toHaveBeenLastCalledWith('Out');

    // The refusal is still the parent's until the parent drops it: an emptied draft shows it again.
    fireEvent.change(input, { target: { value: '' } });
    expect(screen.getByText('Title is required')).toBeInTheDocument();
  });

  it('keeps a cleared title error away until an empty title is committed or Create is clicked', () => {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <CreateTitleHarness />
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(screen.getByText('Title is required')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.editTitle' }));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Out' } });
    expect(screen.queryByText('Title is required')).toBeNull();

    fireEvent.change(input, { target: { value: '' } });
    expect(screen.queryByText('Title is required')).toBeNull();

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('Title is required')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue('');

    fireEvent.change(input, { target: { value: 'Out' } });
    expect(screen.queryByText('Title is required')).toBeNull();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByText('Title is required')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(screen.getByText('Title is required')).toBeInTheDocument();
  });
});

/** The new-incident contract: the page drops the refusal once the draft names the record. */
function CreateTitleHarness() {
  const [title, setTitle] = React.useState('');
  const [titleError, setTitleError] = React.useState<string | null>(null);
  return (
    <>
      <button type="button" onClick={() => setTitleError(title.trim() ? null : 'Title is required')}>Create</button>
      <PortfolioDetailWorkspaceShell
        activeTab="overview"
        tabs={[{ key: 'overview', label: 'Overview' }]}
        onTabChange={() => undefined}
        drawerStorageKey="kanap.test.titleError"
        backLabel="Back"
        onBack={() => undefined}
        title={title}
        titleFallback="New incident"
        canEditTitle
        titleError={titleError}
        titleRequiredMessage="Title is required"
        onTitleDraftChange={(draft) => { if (draft.trim()) setTitleError(null); }}
        onTitleSave={(next) => { setTitle(next); setTitleError(null); }}
      >
        <div>content</div>
      </PortfolioDetailWorkspaceShell>
    </>
  );
}

describe('PortfolioDetailWorkspaceShell Ctrl+S', () => {
  it('saves a date typed in a field and not yet left, with the state of that key press', () => {
    // As the request and project pages: the save shortcut exists once there is something to save,
    // and reads the page state from its closure.
    const saved: string[] = [];
    function Page() {
      const [date, setDate] = React.useState('2026-03-21');
      const [dirty, setDirty] = React.useState(false);
      return (
        <ThemeProvider theme={createAppTheme('light')}>
          <PortfolioDetailWorkspaceShell
            activeTab="overview"
            tabs={[{ key: 'overview', label: 'Overview' }]}
            onTabChange={() => undefined}
            drawerStorageKey="kanap.test.drawerOpen"
            backLabel="Back"
            onBack={() => undefined}
            title="Title"
            titleFallback="Untitled"
            onSaveShortcut={dirty ? () => { saved.push(date); } : undefined}
          >
            <DateEUField label="Start" valueYmd={date} onChangeYmd={(next) => { setDate(next); setDirty(true); }} />
          </PortfolioDetailWorkspaceShell>
        </ThemeProvider>
      );
    }
    render(<Page />);
    const input = screen.getByRole('textbox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '15/04/2026' } });
    const press = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true });
    fireEvent(input, press);
    expect(saved).toEqual(['2026-04-15']);
    expect(press.defaultPrevented).toBe(true);
  });
});


describe('PortfolioDetailWorkspaceShell save shortcut', () => {
  it('keeps the browser from saving the page on a record with no save of its own', () => {
    renderShell({ children: <input aria-label="field" /> });
    const press = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true });
    fireEvent(screen.getByLabelText('field'), press);
    expect(press.defaultPrevented).toBe(true);
  });
});

describe('PortfolioDetailWorkspaceShell history', () => {
  it('draws the History button only when the page gives a history', () => {
    const { unmount } = renderShell({ history: { table: 'accounts', recordId: 'acc-1' } });
    expect(screen.getByRole('button', { name: 'admin:auditLogs.history.title' })).toBeInTheDocument();
    unmount();
    renderShell();
    expect(screen.queryByRole('button', { name: 'admin:auditLogs.history.title' })).toBeNull();
  });

  it('opens the panel on the button and mounts the history only then', () => {
    historyMounts.count = 0;
    renderShell({ history: { table: 'accounts', recordId: 'acc-1' } });
    expect(screen.queryByText('accounts:acc-1:1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'admin:auditLogs.history.title' }));
    expect(screen.getByText('accounts:acc-1:1')).toBeInTheDocument();
    expect(screen.getByText('admin:auditLogs.history.title')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common:buttons.close' })).toBeInTheDocument();
  });

  it('closes with Escape and gives the focus back to the button', async () => {
    historyMounts.count = 0;
    renderShell({ history: { table: 'accounts', recordId: 'acc-1' } });
    const button = screen.getByRole('button', { name: 'admin:auditLogs.history.title' });
    fireEvent.click(button);
    expect(screen.getByText('accounts:acc-1:1')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByText('accounts:acc-1:1')).toBeNull();
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('closes on its close button and mounts a fresh history on each opening', () => {
    historyMounts.count = 0;
    renderShell({ history: { table: 'cost_centers', recordId: 'cc-1' } });
    const button = screen.getByRole('button', { name: 'admin:auditLogs.history.title' });
    fireEvent.click(button);
    expect(screen.getByText('cost_centers:cc-1:1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.close' }));
    expect(screen.queryByText('cost_centers:cc-1:1')).toBeNull();
    fireEvent.click(button);
    expect(screen.getByText('cost_centers:cc-1:2')).toBeInTheDocument();
  });

  it('leaves Tab alone on a saved record', () => {
    renderShell({ properties: <PropertyRow label="Company" required><input aria-label="company" /></PropertyRow> });
    const company = screen.getByLabelText('company');
    company.focus();
    expect(fireEvent.keyDown(company, { key: 'Tab' })).toBe(true);
  });
});

// Tab in a record being created follows the fields to fill: the required ones still empty, then
// the description. From the description, Shift+Tab is the browser's and reaches Create.
describe('PortfolioDetailWorkspaceShell creation Tab', () => {
  afterEach(() => { clearCreationFieldFocus(); });

  const actions = <CreationActions onCreate={() => undefined} onCancel={() => undefined} />;
  const newRecord = { isCreate: true, title: '', canEditTitle: true, titleAutoEdit: true, actions };

  async function tabFromTitle(name: string) {
    const user = userEvent.setup();
    const title = screen.getByRole('textbox', { name: 'Untitled' });
    fireEvent.change(title, { target: { value: name } });
    title.focus();
    await user.tab();
    return user;
  }

  it('goes from the title to the description when nothing is required, ahead of the other fields and of Cancel', async () => {
    renderShell({
      ...newRecord,
      properties: <PropertyRow label="Category"><input aria-label="category" /></PropertyRow>,
      children: <textarea aria-label="description" />,
    });
    await tabFromTitle('Billing');
    expect(screen.getByLabelText('description')).toHaveFocus();
    expect(screen.getByRole('button', { name: 'common:buttons.cancel' })).not.toHaveFocus();
  });

  it('goes from the title to the first required field, then through the fields in screen order, from the last one to the description, and back through the required fields', async () => {
    renderShell({
      ...newRecord,
      properties: (
        <div>
          <PropertyRow label="Optional"><input aria-label="optional" /></PropertyRow>
          <PropertyRow label="Company" required><input aria-label="company" /></PropertyRow>
          <PropertyRow label="Currency" required><input aria-label="currency" defaultValue="EUR" /></PropertyRow>
          <PropertyRow label="Locked" required><input aria-label="locked" disabled /></PropertyRow>
          <PropertyRow label="Account" required><input role="combobox" aria-label="account" disabled /></PropertyRow>
          <PropertyRow label="Start" required><input aria-label="start" /><input aria-label="time" /><button type="button">pick</button></PropertyRow>
        </div>
      ),
      children: <textarea aria-label="notes" />,
    });
    const user = await tabFromTitle('Billing');
    expect(screen.getByLabelText('company')).toHaveFocus();
    // The next field on screen, a default in it or not; one that cannot change is passed by.
    await user.tab();
    expect(screen.getByLabelText('currency')).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText('start')).toHaveFocus();
    // A field of several inputs is crossed first.
    await user.tab();
    expect(screen.getByLabelText('time')).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText('notes')).toHaveFocus();
    screen.getByLabelText('start').focus();
    await user.tab({ shift: true });
    expect(screen.getByLabelText('currency')).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByLabelText('company')).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('textbox', { name: 'Untitled' })).toHaveFocus();
  });

  it('takes the description the page marks over the first free text', async () => {
    renderShell({
      ...newRecord,
      children: (
        <div>
          <textarea aria-label="comment" />
          <div data-creation-description=""><div aria-label="summary" contentEditable suppressContentEditableWarning /></div>
        </div>
      ),
    });
    await tabFromTitle('Billing');
    expect(screen.getByLabelText('summary')).toHaveFocus();
  });

  it('skips the fields still in the creation preview', async () => {
    renderShell({
      ...newRecord,
      properties: (
        <div data-testid="creation-preview" {...{ inert: '' }}>
          <PropertyRow label="Company" required><input aria-label="company" /></PropertyRow>
        </div>
      ),
      children: <textarea aria-label="description" />,
    });
    await tabFromTitle('Billing');
    expect(screen.getByLabelText('description')).toHaveFocus();
  });

  it('hands Tab from the title to the page step when it has one', async () => {
    const titleOnTab = vi.fn();
    renderShell({ ...newRecord, titleOnTab, children: <textarea aria-label="description" /> });
    await tabFromTitle('Billing');
    expect(titleOnTab).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('description')).not.toHaveFocus();
  });

  it('goes from a required field to the next one on screen, required or not, on a record created and still showing Create and Cancel', async () => {
    const user = userEvent.setup();
    renderShell({
      title: 'Billing',
      canEditTitle: true,
      actions,
      properties: (
        <div>
          <PropertyRow label="Company" required><input aria-label="company" /></PropertyRow>
          <PropertyRow label="Type"><input aria-label="type" /></PropertyRow>
          <PropertyRow label="Start" required><input aria-label="start" /></PropertyRow>
        </div>
      ),
    });
    screen.getByLabelText('company').focus();
    await user.tab();
    expect(screen.getByLabelText('type')).toHaveFocus();
    await user.tab();
    expect(screen.getByLabelText('start')).toHaveFocus();
  });

  it('leaves Tab on a saved title to reach Cancel', async () => {
    const user = userEvent.setup();
    renderShell({
      canEditTitle: true,
      title: 'Saved',
      actions: <><button type="button">Cancel</button><button type="button">Create</button></>,
      properties: <input aria-label="category" />,
    });
    fireEvent.keyDown(screen.getByRole('button', { name: 'common:buttons.editTitle' }), { key: 'Enter' });
    await user.tab();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('leaves an empty creation title to the browser when nothing waits, which reaches Cancel', async () => {
    const user = userEvent.setup();
    renderShell({ ...newRecord, properties: <input aria-label="category" /> });
    screen.getByRole('textbox', { name: 'Untitled' }).focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'common:buttons.cancel' })).toHaveFocus();
  });

  it('reaches Create with one Shift+Tab from a description that follows it directly', async () => {
    renderShell({ ...newRecord, children: <textarea aria-label="description" /> });
    const user = await tabFromTitle('Billing');
    expect(screen.getByLabelText('description')).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'common:buttons.create' })).toHaveFocus();
  });
});
