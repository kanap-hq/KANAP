import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import { catalogDefaults } from '../../utils/itOpsSettingsLocalization';
import EnumEditor, { descriptionColumn, keepRowInList, nameColumn, physicalColumn, reorderById, retiredColumn, type EnumEditorColumn, type EnumItem } from './EnumEditor';
import { catalogEditorIssues, catalogListIssues } from './catalogValidation';

const serviceMocks = vi.hoisted(() => ({ fetchCatalogUsage: vi.fn() }));
vi.mock('../../services/itOpsSettings', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../services/itOpsSettings')>(),
  fetchCatalogUsage: serviceMocks.fetchCatalogUsage,
}));

const items = [
  { code: 'analytics', label: 'Analytics', deprecated: false },
  { code: 'security', label: 'Security', deprecated: false },
  { code: 'lan', label: 'LAN', deprecated: false },
];

const segments = [
  { code: 'guest', label: 'Guest', deprecated: false },
  { code: 'wifi', label: 'Wi-Fi', deprecated: false },
];

const tc = (key: string) => i18n.t(`common:${key}`);

function renderEditor(props: Partial<React.ComponentProps<typeof EnumEditor<any>>> = {}) {
  const onChange = vi.fn();
  const onCommit = vi.fn();
  const view = render(
    <MemoryRouter>
      <ThemeProvider theme={createAppTheme('light')}>
        <EnumEditor items={items} onChange={onChange} onCommit={onCommit} usageList="applicationCategories" {...props} />
      </ThemeProvider>
    </MemoryRouter>,
  );
  return { onChange, onCommit, view };
}

const lastRows = (onChange: ReturnType<typeof vi.fn>) => onChange.mock.calls[onChange.mock.calls.length - 1][0];
const lastHow = (onChange: ReturnType<typeof vi.fn>) => onChange.mock.calls[onChange.mock.calls.length - 1][1];

describe('catalogListIssues', () => {
  it('flags empty, duplicate, code-colliding and comma names, and keeps the names of server-managed rows taken', () => {
    const issues = catalogListIssues([
      { code: 'a', label: 'Same' }, { code: 'b', label: ' same ' }, { code: 'c', label: '' },
      { code: 'high', label: 'High' }, { code: 'd', label: 'high' }, { code: 'e', label: 'Web, mobile' }, { code: 'locked', label: '' },
    ], { forbidComma: true, skipCodes: new Set(['locked']) });
    expect([...issues.entries()].sort()).toEqual([[0, 'nameExists'], [1, 'nameExists'], [2, 'nameRequired'], [3, 'nameExists'], [4, 'nameExists'], [5, 'noComma']]);
    expect(catalogListIssues([{ code: 'high', label: 'Élevée' }, { code: 'custom', label: 'high' }]).get(1)).toBe('nameMatchesCode');
    expect(catalogListIssues([{ code: 'high', label: 'high' }]).size).toBe(0);
    // A built-in status still owns its name: a value named the same is flagged, and so is the status.
    const locked = catalogListIssues([{ code: 'active', label: 'Active' }, { code: '', label: 'active' }], { skipCodes: new Set(['active']) });
    expect([...locked.entries()].sort()).toEqual([[0, 'nameExists'], [1, 'nameExists']]);
  });

  it('flags two values shown with the same name in the language of the person', () => {
    const rows = [{ code: 'guest', label: 'Guest' }, { code: '', label: 'Invités' }, { code: 'lan', label: 'LAN' }];
    const shown = (row: { code?: string; label?: string }) => (row.code === 'guest' ? 'Invités' : row.label ?? '');
    expect([...catalogEditorIssues(rows, shown).entries()].sort()).toEqual([[0, 'nameExists'], [1, 'nameExists']]);
    expect(catalogEditorIssues(rows, (row) => row.label ?? '').size).toBe(0);
  });
});

describe('EnumEditor', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(async () => { await act(async () => { await i18n.changeLanguage('en'); }); });

  it('shows names without any code field and flags a duplicate name on both rows', () => {
    renderEditor();
    expect(screen.queryByText('Code')).not.toBeInTheDocument();
    const names = screen.getAllByRole('textbox', { name: 'Name' });
    expect(names).toHaveLength(3);
    fireEvent.change(names[1], { target: { value: 'analytics' } });
    expect(screen.getAllByText('This name already exists')).toHaveLength(2);
    // The field at fault is marked, and its message describes it.
    const taken = screen.getAllByRole('textbox', { name: 'Name' }).filter((field) => field.getAttribute('aria-invalid') === 'true');
    expect(taken).toHaveLength(2);
    expect(document.getElementById(taken[0].getAttribute('aria-describedby')!)).toHaveTextContent('This name already exists');
    expect(screen.getAllByRole('textbox', { name: 'Name' })[2]).toHaveAttribute('aria-invalid', 'false');
  });

  it('marks Name as required, shows the example and no helper under an empty name', () => {
    renderEditor({ items: [{ code: '', label: '', deprecated: false }], namePlaceholder: 'e.g., Productivity' });
    expect(screen.getByRole('columnheader', { name: /Name/ })).toHaveTextContent('*');
    expect(screen.queryByText('A name is required')).not.toBeInTheDocument();
    const name = screen.getByRole('textbox', { name: 'Name' });
    expect(name).toBeRequired();
    expect(name).toHaveAttribute('placeholder', 'e.g., Productivity');
  });

  it('shows a shipped value by its name in the language of the person, and sends it back with its base name', async () => {
    await act(async () => { await i18n.changeLanguage('fr'); });
    const { onChange } = renderEditor({ items: segments, defaults: catalogDefaults('networkSegments'), usageList: 'networkSegments' });
    const names = screen.getAllByRole('textbox', { name: tc('enumEditor.name') });
    expect(names.map((field) => (field as HTMLInputElement).value)).toEqual(['Invités', 'Wi-Fi']);
    fireEvent.click(screen.getByRole('checkbox', { name: `${tc('enumEditor.noLongerOffered')} Wi-Fi` }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(lastRows(onChange)[0]).toMatchObject({ code: 'guest', label: 'Guest' });
    expect(lastRows(onChange)[0].translations).toBeUndefined();
    expect(lastHow(onChange)).toBe('choose');
  });

  it('makes a retyped name the base name and drops only the translation typed in the language of the person', async () => {
    await act(async () => { await i18n.changeLanguage('fr'); });
    const row = { code: 'guest', label: 'Guest', deprecated: false, translations: { fr: { label: 'Visiteurs' }, de: { label: 'Besucher' } } };
    const { onChange } = renderEditor({ items: [row], defaults: catalogDefaults('networkSegments') });
    const name = screen.getByRole('textbox', { name: tc('enumEditor.name') });
    expect(name).toHaveValue('Visiteurs');
    fireEvent.change(name, { target: { value: 'Réseau invités' } });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(lastRows(onChange)[0]).toMatchObject({ code: 'guest', label: 'Réseau invités', translations: { de: { label: 'Besucher' } } });
    expect(lastRows(onChange)[0].translations.fr).toBeUndefined();
    expect(lastHow(onChange)).toBe('type');
  });

  it('gives a value back its shipped base name when its shipped French name is typed again', async () => {
    await act(async () => { await i18n.changeLanguage('fr'); });
    const row = { code: 'virtual_machine', label: 'VM maison', deprecated: false, translations: { de: { label: 'VM' } } };
    const { onChange } = renderEditor({ items: [row], defaults: catalogDefaults('serverKinds'), usageList: 'serverKinds' });
    const name = screen.getByRole('textbox', { name: tc('enumEditor.name') });
    expect(name).toHaveValue('VM maison');
    fireEvent.change(name, { target: { value: 'Machine virtuelle' } });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(lastRows(onChange)[0]).toMatchObject({ code: 'virtual_machine', label: 'Virtual Machine', translations: { de: { label: 'VM' } } });
    expect(name).toHaveValue('Machine virtuelle');
  });

  it('keeps the shipped base name when the English name shown is typed again', async () => {
    const row = { code: 'virtual_machine', label: 'Virtual Machine', deprecated: false };
    const { onChange } = renderEditor({ items: [row], defaults: catalogDefaults('serverKinds'), usageList: 'serverKinds' });
    const name = screen.getByRole('textbox', { name: tc('enumEditor.name') });
    expect(name).toHaveValue('Virtual machine');
    fireEvent.change(name, { target: { value: 'Virtual machin' } });
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    fireEvent.change(name, { target: { value: 'Virtual machine' } });
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    expect(lastRows(onChange)[0].label).toBe('Virtual Machine');
    expect(name).toHaveValue('Virtual machine');
  });

  it('sends the row as stored when a letter is typed and erased', async () => {
    await act(async () => { await i18n.changeLanguage('fr'); });
    const row = { code: 'virtual_machine', label: 'Virtual Machine', deprecated: false };
    const { onChange } = renderEditor({ items: [row], defaults: catalogDefaults('serverKinds'), usageList: 'serverKinds' });
    const name = screen.getByRole('textbox', { name: tc('enumEditor.name') });
    fireEvent.change(name, { target: { value: 'Machine virtuelleX' } });
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(lastRows(onChange)[0].label).toBe('Machine virtuelleX');
    fireEvent.change(name, { target: { value: 'Machine virtuelle' } });
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    const { localId: _localId, ...sent } = lastRows(onChange)[0];
    expect(sent).toEqual(row);
  });

  it('flags an added value named like the shipped translation of another one', async () => {
    await act(async () => { await i18n.changeLanguage('fr'); });
    renderEditor({ items: [...segments, { code: '', label: 'Invités', deprecated: false }], defaults: catalogDefaults('networkSegments') });
    expect(screen.getAllByText(tc('enumEditor.nameExists'))).toHaveLength(2);
  });

  it('previews the shipped translation in the dialog and stores a typed one, which darkens the icon', async () => {
    const { onChange, view } = renderEditor({ items: segments, defaults: catalogDefaults('networkSegments') });
    const icon = screen.getByRole('button', { name: 'Translate Guest' });
    const plain = getComputedStyle(icon).color;
    fireEvent.click(icon);
    const french = await screen.findByRole('textbox', { name: 'Name Français' });
    expect(french).toHaveAttribute('placeholder', 'Shown: Invités');
    fireEvent.change(french, { target: { value: 'Visiteurs' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(lastRows(onChange)[0]).toMatchObject({ code: 'guest', label: 'Guest', translations: { fr: { label: 'Visiteurs' } } });
    expect(lastHow(onChange)).toBe('choose');
    view.rerender(
      <MemoryRouter>
        <ThemeProvider theme={createAppTheme('light')}>
          <EnumEditor items={lastRows(onChange)} onChange={onChange} defaults={catalogDefaults('networkSegments')} />
        </ThemeProvider>
      </MemoryRouter>,
    );
    expect(getComputedStyle(screen.getByRole('button', { name: 'Translate Guest' })).color).not.toBe(plain);
    expect(getComputedStyle(screen.getByRole('button', { name: 'Translate Wi-Fi' })).color).toBe(plain);
  });

  it('adds a row at the bottom with the cursor in its name, and commits when a field is left', async () => {
    const { onChange, onCommit } = renderEditor({ newRow: () => ({ is_physical: true }) as Partial<EnumItem> });
    fireEvent.click(screen.getByRole('button', { name: 'Add an item' }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(lastRows(onChange).map((row: any) => row.code)).toEqual(['analytics', 'security', 'lan', '']);
    expect(lastRows(onChange)[3]).toMatchObject({ label: '', deprecated: false, is_physical: true });
    const names = screen.getAllByRole('textbox', { name: 'Name' });
    await waitFor(() => expect(names[3]).toHaveFocus());
    fireEvent.blur(names[3]);
    expect(onCommit).toHaveBeenCalled();
  });

  it('removes an unused value directly and offers to stop offering a used one', async () => {
    serviceMocks.fetchCatalogUsage.mockResolvedValueOnce({ total: 0, usage: [] });
    const { onChange } = renderEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Delete LAN' }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(lastRows(onChange).map((row: any) => row.code)).toEqual(['analytics', 'security']);
    expect(lastHow(onChange)).toBe('choose');
    expect(serviceMocks.fetchCatalogUsage).toHaveBeenCalledWith('applicationCategories', { code: 'lan' });

    serviceMocks.fetchCatalogUsage.mockResolvedValueOnce({ total: 3, usage: [{ record: 'applications', count: 3, listPath: '/it/applications?filters=x' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Delete Analytics' }));
    expect(await screen.findByText('Value still in use')).toBeInTheDocument();
    expect(screen.getByText('3 applications')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View' })).toHaveAttribute('href', '/it/applications?filters=x');
    fireEvent.click(screen.getByRole('button', { name: 'Stop offering' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    expect(lastRows(onChange).find((row: any) => row.code === 'analytics').deprecated).toBe(true);
    expect(lastRows(onChange)).toHaveLength(2);
  });

  it('shows a built-in value as text and keeps protected values without a delete action', () => {
    renderEditor({ lockedCodes: ['analytics'], protectedCodes: ['lan'] });
    expect(screen.getAllByRole('textbox', { name: 'Name' })).toHaveLength(2);
    expect(screen.getByText('Analytics')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Stop offering Analytics' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Translate Analytics' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Delete / })).toHaveLength(1);
    expect(screen.getAllByText('Built-in')).toHaveLength(2);
  });

  it('declares extra columns, and saves a ticked box at once', async () => {
    const t = i18n.getFixedT('en', 'common');
    const { onChange } = renderEditor({
      items: [{ code: 'vm', label: 'Virtual machine', is_physical: false, deprecated: false }],
      columns: [nameColumn(t, '50%'), physicalColumn(t), retiredColumn(t)],
      protectedCodes: ['vm'],
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Physical Virtual machine' }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(lastRows(onChange)[0].is_physical).toBe(true);
    expect(lastHow(onChange)).toBe('choose');
    expect(screen.queryByRole('button', { name: /^Delete / })).not.toBeInTheDocument();
  });

  it('names the actions column for a screen reader with a text one pixel wide, inside the list', () => {
    renderEditor();
    const header = screen.getByRole('columnheader', { name: 'Actions' });
    const hidden = getComputedStyle(header.firstElementChild as HTMLElement);
    expect(hidden.position).toBe('absolute');
    expect(hidden.width).toBe('1px');
    expect(hidden.height).toBe('1px');
  });

  it('locks every field and hides add, delete and translate for a reader', () => {
    renderEditor({ readOnly: true });
    const fields = [...screen.getAllByRole('textbox'), ...screen.getAllByRole('checkbox')];
    expect(fields.length).toBeGreaterThan(0);
    fields.forEach((field) => expect(field).toBeDisabled());
    expect(screen.queryByRole('button', { name: /^Delete / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Translate/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add an item' })).not.toBeInTheDocument();
    expect(screen.queryByText('Built-in')).not.toBeInTheDocument();
  });
});

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * jsdom lays nothing out: each table row stands 36px under the previous one, so the keyboard sensor
 * finds it, and a table body holds its rows.
 */
function layRowsOut() {
  return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const index = this.tagName === 'TR' && this.parentElement ? Array.from(this.parentElement.children).indexOf(this) : -1;
    const top = index < 0 ? 0 : index * 36;
    const height = this.tagName === 'TBODY' ? this.children.length * 36 : index < 0 ? 0 : 36;
    return { x: 0, y: top, top, left: 0, width: 400, height, right: 400, bottom: top + height, toJSON() { return {}; } } as DOMRect;
  });
}

/** Picks the row up with Space, moves it once, and drops it. The keyboard sensor listens on the document. */
async function keyboardMove(handle: HTMLElement, arrow: 'ArrowUp' | 'ArrowDown') {
  handle.focus();
  await act(async () => { fireEvent.keyDown(handle, { key: ' ', code: 'Space' }); await tick(); });
  await act(async () => { fireEvent.keyDown(document, { key: arrow, code: arrow }); await tick(); });
  await act(async () => { fireEvent.keyDown(document, { key: ' ', code: 'Space' }); await tick(); });
}

const subnets = [
  { location_id: 'site-a', cidr: '10.1.0.0/24', vlan_number: 10, deprecated: false },
  { location_id: 'site-a', cidr: '10.2.0.0/24', deprecated: false },
];
const subnetColumnsForTest = (t: ReturnType<typeof i18n.getFixedT>): EnumEditorColumn<any>[] => [
  {
    key: 'cidr',
    header: 'CIDR',
    render: (item, onChange, isLocked, isFocused, focusRef, cell) => (
      <input aria-label={`CIDR ${cell.shownName}`.trim()} value={item.cidr ?? ''} disabled={isLocked} ref={isFocused ? focusRef : undefined} onChange={(e) => onChange({ cidr: e.target.value })} />
    ),
  },
  {
    key: 'vlan_number',
    header: 'VLAN',
    render: (item, onChange, isLocked, isFocused, focusRef, cell) => (
      <input aria-label={`VLAN ${cell.shownName}`.trim()} value={item.vlan_number ?? ''} disabled={isLocked} ref={isFocused ? focusRef : undefined} onChange={(e) => onChange({ vlan_number: Number(e.target.value) })} />
    ),
  },
  retiredColumn(t),
];
const subnetIdentity = {
  key: (row: any) => (row.location_id && row.cidr ? `${row.location_id}:${row.cidr}` : ''),
  usageKey: (row: any) => ({ location_id: row.location_id, cidr: row.cidr }),
  name: (row: any) => row.cidr || '',
};

describe('EnumEditor additions', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(async () => {
    vi.restoreAllMocks();
    await act(async () => { await i18n.changeLanguage('en'); });
  });

  it('reorders rows by their id and leaves the list untouched when nothing moves', () => {
    const rows = [{ localId: 'a', code: 'tier_2' }, { localId: 'b', code: 'tier_0' }, { localId: 'c', code: 'tier_1' }];
    expect(reorderById(rows, 'c', 'a').map((row) => row.code)).toEqual(['tier_1', 'tier_2', 'tier_0']);
    expect(reorderById(rows, 'a', 'missing')).toBe(rows);
    expect(reorderById(rows, 'a', 'a')).toBe(rows);
  });

  it('moves a row with its handle from the keyboard, saved at once, and shows no handle to a reader', async () => {
    layRowsOut();
    const { onChange, view } = renderEditor({ reorder: true });
    const handles = screen.getAllByRole('button', { name: /^Drag to reorder / });
    expect(handles.map((handle) => handle.getAttribute('aria-label'))).toEqual(['Drag to reorder Analytics', 'Drag to reorder Security', 'Drag to reorder LAN']);
    await keyboardMove(handles[2], 'ArrowUp');
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(lastRows(onChange).map((row: any) => row.code)).toEqual(['analytics', 'lan', 'security']);
    expect(lastHow(onChange)).toBe('choose');
    view.unmount();
    renderEditor({ reorder: true, readOnly: true });
    expect(screen.queryByRole('button', { name: /Drag to reorder/ })).not.toBeInTheDocument();
  });

  it('keeps a dragged row in its list, upright: a move past the last or the first row stops at it', () => {
    const transform = { x: 15, y: 0, scaleX: 1, scaleY: 1 };
    const list = { top: 100, bottom: 300 };
    // The last row, pulled 200px down, stays where it is; the first one, pushed 50px up, too.
    expect(keepRowInList({ ...transform, y: 200 }, { top: 260, bottom: 300 }, list)).toEqual({ ...transform, x: 0, y: 0 });
    expect(keepRowInList({ ...transform, y: -50 }, { top: 100, bottom: 140 }, list)).toEqual({ ...transform, x: 0, y: 0 });
    // A row in the middle goes as far as the first row, and no further.
    expect(keepRowInList({ ...transform, y: -200 }, { top: 220, bottom: 260 }, list)).toEqual({ ...transform, x: 0, y: -120 });
    expect(keepRowInList({ ...transform, y: 200 }, { top: 140, bottom: 180 }, list)).toEqual({ ...transform, x: 0, y: 120 });
    // Inside the list the row follows the pointer, up and down only.
    expect(keepRowInList({ ...transform, y: 60 }, { top: 140, bottom: 180 }, list)).toEqual({ ...transform, x: 0, y: 60 });
    // Not measured yet: the row still never moves sideways.
    expect(keepRowInList({ ...transform, y: 60 }, null, null)).toEqual({ ...transform, x: 0, y: 60 });
  });

  it('moves the dragged row without stretching it', async () => {
    layRowsOut();
    renderEditor({ reorder: true });
    const handle = screen.getAllByRole('button', { name: /^Drag to reorder / })[2];
    handle.focus();
    await act(async () => { fireEvent.keyDown(handle, { key: ' ', code: 'Space' }); await tick(); });
    await act(async () => { fireEvent.keyDown(document, { key: 'ArrowUp', code: 'ArrowUp' }); await tick(); });
    const row = handle.closest('tr') as HTMLElement;
    expect(row.style.transform).toMatch(/translate3d/);
    expect(row.style.transform).not.toMatch(/scale/);
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' }); await tick(); });
  });

  it('edits rows without name nor code by their identity: no name check, removal checked on the row key', async () => {
    const t = i18n.getFixedT('en', 'common');
    serviceMocks.fetchCatalogUsage.mockResolvedValueOnce({ total: 0, usage: [] });
    const { onChange } = renderEditor({ items: subnets as any, columns: subnetColumnsForTest(t), rowIdentity: subnetIdentity, usageList: 'subnets', translatable: false });
    expect(screen.queryByText('This name already exists')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Translate/ })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Stop offering 10.2.0.0/24' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete 10.2.0.0/24' }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(serviceMocks.fetchCatalogUsage).toHaveBeenCalledWith('subnets', { location_id: 'site-a', cidr: '10.2.0.0/24' });
    expect(lastRows(onChange).map((row: any) => row.cidr)).toEqual(['10.1.0.0/24']);
  });

  it('puts the cursor of a new row in the focus column, and adds no name nor code to a row without them', async () => {
    const t = i18n.getFixedT('en', 'common');
    const { onChange } = renderEditor({ items: subnets as any, columns: subnetColumnsForTest(t), rowIdentity: subnetIdentity, focusKey: 'cidr', newRow: () => ({ location_id: 'site-a', cidr: '' }) as any });
    fireEvent.click(screen.getByRole('button', { name: 'Add an item' }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(lastRows(onChange)[2]).toMatchObject({ location_id: 'site-a', cidr: '', deprecated: false });
    expect(lastRows(onChange)[2]).not.toHaveProperty('label');
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'CIDR' })).toHaveFocus());
  });

  it('says the issues of the list under the column at fault', () => {
    const t = i18n.getFixedT('en', 'common');
    renderEditor({
      items: subnets as any,
      columns: subnetColumnsForTest(t),
      rowIdentity: subnetIdentity,
      rowIssues: (rows: any[]) => new Map(rows.map((row, index) => [index, row.vlan_number ? [{ column: 'vlan_number', text: 'A number from 1 to 4094' }] : []])),
    });
    const issue = screen.getByText('A number from 1 to 4094');
    expect(issue.closest('td')).toBe(screen.getByRole('textbox', { name: 'VLAN 10.1.0.0/24' }).closest('td'));
  });

  it('keeps one value offered: its box stays clear and its deletion is refused under it', async () => {
    const { onChange } = renderEditor({ items: [{ code: 'a', label: 'Alpha', deprecated: false }, { code: 'b', label: 'Beta', deprecated: true }], keepOneOffered: true });
    expect(screen.getByRole('checkbox', { name: 'Stop offering Alpha' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Stop offering Beta' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Alpha' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Keep at least one value offered.');
    expect(onChange).not.toHaveBeenCalled();
    expect(serviceMocks.fetchCatalogUsage).not.toHaveBeenCalled();
  });

  it('counts only named values as offered: an added empty row leaves the last level guarded', async () => {
    const { onChange } = renderEditor({ items: [{ code: 'a', label: 'Alpha', deprecated: false }], keepOneOffered: true });
    fireEvent.click(screen.getByRole('button', { name: 'Add an item' }));
    await waitFor(() => expect(screen.getAllByRole('textbox', { name: 'Name' })).toHaveLength(2));
    expect(screen.getByRole('checkbox', { name: 'Stop offering Alpha' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Alpha' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Keep at least one value offered.');
    expect(onChange.mock.calls[onChange.mock.calls.length - 1][0].map((row: EnumItem) => row.code)).toEqual(['a', '']);
    expect(serviceMocks.fetchCatalogUsage).not.toHaveBeenCalled();
  });

  it.each([
    ['removes', { total: 0, usage: [] }],
    ['retires', { total: 2, usage: [{ record: 'applications', count: 2, listPath: '/it/applications' }] }],
  ])('checks the last offered level again when the deletion %s it, after the usage is read', async (how, usage) => {
    let answer: (value: unknown) => void = () => undefined;
    serviceMocks.fetchCatalogUsage.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    const { onChange } = renderEditor({ items: [{ code: 'a', label: 'Alpha', deprecated: false }, { code: 'b', label: 'Beta', deprecated: false }], keepOneOffered: true });
    fireEvent.click(screen.getByRole('button', { name: 'Delete Alpha' }));
    // Beta stops being offered while the usage of Alpha is read.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Stop offering Beta', hidden: true }));
    await act(async () => { answer(usage); });
    if (how === 'retires') fireEvent.click(await screen.findByRole('button', { name: 'Stop offering' }));
    expect(await screen.findByText('Keep at least one value offered.')).toBeInTheDocument();
    const rows = onChange.mock.calls[onChange.mock.calls.length - 1][0] as EnumItem[];
    expect(rows.map((row) => [row.code, !!row.deprecated])).toEqual([['a', false], ['b', true]]);
  });

  it('says under the list when no named level is offered any more', async () => {
    renderEditor({ items: [{ code: 'a', label: 'Alpha', deprecated: false }], keepOneOffered: true });
    fireEvent.click(screen.getByRole('button', { name: 'Add an item' }));
    const added = (await screen.findAllByRole('textbox', { name: 'Name' }))[1];
    fireEvent.change(added, { target: { value: 'Gamma' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Stop offering Alpha' }));
    expect(screen.queryByText('Keep at least one value offered.')).not.toBeInTheDocument();
    fireEvent.change(added, { target: { value: '' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Keep at least one value offered.');
  });

  it('keeps the typed text under the cursor, and shows it in the person\'s language once the field is left', async () => {
    await act(async () => { await i18n.changeLanguage('fr'); });
    const t = i18n.getFixedT('fr', 'common');
    const description = 'Business servers, applications, databases and middleware.';
    const { onChange } = renderEditor({
      items: [{ code: 'tier_1', label: 'Zone métier', description: 'Nos serveurs', deprecated: false }],
      columns: [nameColumn(t), descriptionColumn(t, { maxLength: 2000, optional: true }), retiredColumn(t)],
      defaults: catalogDefaults('adminZones'),
    });
    // The English shipped texts, typed in French: stored as shipped, shown as typed while the field has the cursor.
    const name = screen.getByRole('textbox', { name: 'Nom' });
    fireEvent.focus(name);
    fireEvent.change(name, { target: { value: 'Tier 1 (servers and applications)' } });
    await waitFor(() => expect(lastRows(onChange)[0].label).toBe('Tier 1 (servers and applications)'));
    expect(name).toHaveValue('Tier 1 (servers and applications)');
    fireEvent.blur(name);
    expect(name).not.toHaveValue('Tier 1 (servers and applications)');
    const field = screen.getByRole('textbox', { name: /^Description / });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: description } });
    await waitFor(() => expect(lastRows(onChange)[0].description).toBe(description));
    expect(field).toHaveValue(description);
    fireEvent.blur(field);
    expect(field).toHaveValue('Serveurs métier, applications, bases de données et middleware.');
  });

  it('shows a shipped description in the language of the person and makes a retyped one the base description', async () => {
    await act(async () => { await i18n.changeLanguage('fr'); });
    const t = i18n.getFixedT('fr', 'common');
    const description = 'Business servers, applications, databases and middleware.';
    const { onChange } = renderEditor({
      items: [{ code: 'tier_1', label: 'Tier 1 (servers and applications)', description, deprecated: false, translations: { fr: { description: 'Serveurs maison' } } }],
      columns: [nameColumn(t), descriptionColumn(t, { maxLength: 2000, optional: true }), retiredColumn(t)],
      defaults: catalogDefaults('adminZones'),
      translateDescription: true,
    });
    const field = screen.getByRole('textbox', { name: /^Description Tier 1/ });
    expect(field).toHaveValue('Serveurs maison');
    expect(field).toHaveAttribute('maxlength', '2000');
    fireEvent.change(field, { target: { value: 'Serveurs métier, applications, bases de données et middleware.' } });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    // The shipped French text typed again gives back the shipped description, and the own translation goes.
    expect(lastRows(onChange)[0]).toMatchObject({ description });
    expect(lastRows(onChange)[0].translations).toBeUndefined();
    fireEvent.change(field, { target: { value: 'Nos serveurs' } });
    await waitFor(() => expect(lastRows(onChange)[0].description).toBe('Nos serveurs'));
    fireEvent.change(field, { target: { value: '' } });
    await waitFor(() => expect(lastRows(onChange)[0].description).toBeUndefined());
  });

  it('offers the description in the Translate dialog when asked', async () => {
    renderEditor({ items: [{ code: 'tier_0', label: 'Tier 0', description: 'Identity core', deprecated: false } as any], translateDescription: true });
    fireEvent.click(screen.getByRole('button', { name: 'Translate Tier 0' }));
    expect(await screen.findByRole('textbox', { name: 'Description Français' })).toHaveAttribute('maxlength', '4000');
    expect(screen.getByRole('textbox', { name: 'Name Français' })).toHaveAttribute('maxlength', '200');
  });

  it('says on hover where to find the value of a column', async () => {
    const t = i18n.getFixedT('en', 'common');
    renderEditor({ columns: [nameColumn(t), { key: 'forest', header: 'Forest', hint: 'Active Directory Domains and Trusts.' }, retiredColumn(t)] });
    fireEvent.mouseOver(screen.getByText('Forest'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Active Directory Domains and Trusts.');
  });
});
