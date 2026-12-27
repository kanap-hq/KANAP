import { ThemeProvider } from '@mui/material/styles';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let userId: string | null = 'user-1';
let tenantSlug = 'acme';
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ profile: userId ? { id: userId } : null }) }));
vi.mock('../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug }) }));

import { createAppTheme } from '../config/ThemeContext';
import WorkspaceTabs, { withTabClick } from '../pages/portfolio/workspace/WorkspaceTabs';
import { useRecordTab, useRecordTabMemory } from './useRecordTab';

let store: Record<string, string>;
const KEY = 'kanap-record-tab:acme:user-1:application';

beforeEach(() => {
  userId = 'user-1';
  tenantSlug = 'acme';
  store = {};
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, value: string) => { store[key] = String(value); },
  });
});
afterEach(() => vi.unstubAllGlobals());

const TABS = ['overview', 'relations', 'history'].map((key) => ({ key, label: key }));
/** Every tab each render showed, so that a flash of the default one is seen. */
let shown: string[];
let go: ReturnType<typeof useNavigate>;

function RecordPage() {
  const { params, rememberTab } = useRecordTab('application');
  const location = useLocation();
  go = useNavigate();
  const tab = TABS.some(({ key }) => key === params.tab) ? params.tab! : 'overview';
  shown.push(tab);
  return (
    <>
      <output>{`${location.pathname}${location.search}${location.hash}`}</output>
      <i>{JSON.stringify(location.state)}</i>
      <WorkspaceTabs tabs={withTabClick(TABS, rememberTab)} activeTab={tab} onTabChange={(next) => go(`/it/applications/${params.id}/${next}`)} />
    </>
  );
}

function open(entry: string | { pathname: string; state?: unknown; search?: string; hash?: string }) {
  shown = [];
  return render(
    <ThemeProvider theme={createAppTheme('light')}><MemoryRouter initialEntries={['/list', entry]} initialIndex={1}>
      <Routes>
        <Route path="/list" element={<output>list</output>} />
        <Route path="/it/applications/:id" element={<RecordPage />} />
        <Route path="/it/applications/:id/:tab" element={<RecordPage />} />
      </Routes>
    </MemoryRouter></ThemeProvider>,
  );
}
const address = () => screen.getByRole('status').textContent;

describe('useRecordTabMemory', () => {
  it('keeps one tab per type, user and workspace', () => {
    const memory = (type: 'application' | 'project') => renderHook(() => useRecordTabMemory(type)).result.current;
    memory('application').remember('relations');
    expect(store).toEqual({ [KEY]: 'relations' });
    expect(memory('application').recall()).toBe('relations');
    expect(memory('project').recall()).toBeNull();
    userId = 'user-2';
    expect(memory('application').recall()).toBeNull();
    userId = 'user-1';
    tenantSlug = 'other';
    expect(memory('application').recall()).toBeNull();
  });

  it.each(['', '../admin', 'Relations?x=1', '{"tab":"relations"}'])('ignores the unreadable value %j', (value) => {
    store[KEY] = value;
    expect(renderHook(() => useRecordTabMemory('application')).result.current.recall()).toBeNull();
  });

  it('works without a storage', () => {
    const refuse = () => { throw new Error('denied'); };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
    const { recall, remember } = renderHook(() => useRecordTabMemory('application')).result.current;
    expect(() => remember('relations')).not.toThrow();
    expect(recall()).toBeNull();
    open('/it/applications/APP-4');
    expect(address()).toBe('/it/applications/APP-4/overview');
  });
});

describe('useRecordTab', () => {
  it('opens the last tab used from the first render, and completes the address with what it carries', () => {
    store[KEY] = 'relations';
    open({ pathname: '/it/applications/APP-4', search: '?sort=name:ASC', hash: '#x', state: { from: 'list' } });
    expect(new Set(shown)).toEqual(new Set(['relations']));
    expect(address()).toBe('/it/applications/APP-4/relations?sort=name:ASC#x');
    expect(screen.getByText('{"from":"list"}')).toBeInTheDocument();
  });

  it('completes the address in place: Back leaves the record', () => {
    open('/it/applications/APP-4');
    act(() => { go(-1); });
    expect(address()).toBe('list');
  });

  it('Back after a change of tab shows the tab the record was opened on', () => {
    open('/it/applications/APP-4');
    fireEvent.click(screen.getByRole('tab', { name: 'relations' }));
    expect(address()).toBe('/it/applications/APP-4/relations');
    act(() => { go(-1); });
    expect(address()).toBe('/it/applications/APP-4/overview');
  });

  it('a click in the tab bar is remembered, the tab already shown included', () => {
    store[KEY] = 'relations';
    open('/it/applications/APP-4/overview');
    fireEvent.click(screen.getByRole('tab', { name: 'overview' }));
    expect(store[KEY]).toBe('overview');
    fireEvent.click(screen.getByRole('tab', { name: 'history' }));
    expect(store[KEY]).toBe('history');
  });

  it('an address that names its tab is followed, and changes nothing', () => {
    store[KEY] = 'relations';
    open('/it/applications/APP-4/overview');
    expect(shown).not.toContain('relations');
    act(() => { go('/it/applications/APP-5/history'); });
    expect(address()).toBe('/it/applications/APP-5/history');
    expect(store[KEY]).toBe('relations');
  });

  it('a tab the page does not have opens its default one and keeps the memory', () => {
    store[KEY] = 'costs';
    open('/it/applications/APP-4');
    expect(new Set(shown)).toEqual(new Set(['overview']));
    expect(store[KEY]).toBe('costs');
  });

  it('leaves a new record alone', () => {
    store[KEY] = 'relations';
    open('/it/applications/new');
    expect(address()).toBe('/it/applications/new');
    expect(shown).not.toContain('relations');
  });
});
