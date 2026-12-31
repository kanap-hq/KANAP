import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import { NotifyProvider } from '../notify/NotifyProvider';
import ChangeTypeButton from './ChangeTypeButton';
import type { TypeChangeItem, TypeChangePreview, TypeChangeResult } from './changeType';

const post = vi.fn();
vi.mock('../../api', () => ({ default: { get: vi.fn(async () => ({ data: {} })), post: (...args: any[]) => post(...args) } }));
const rights = { levels: {} as Record<string, string[]> };
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: (resource: string, level: string) => (rights.levels[resource] ?? []).includes(level) }) }));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({ default: () => ({ byField: { technologyFamily: [{ code: 'database', label: 'Database' }, { code: 'operating_system', label: 'Operating system' }] } }) }));

const ALL = ['reader', 'member', 'admin'];
const PAPERCUT: TypeChangeItem = { kind: 'technology', id: 't-4', reference: 'TEC-4', name: 'PaperCut' };
const ZIP: TypeChangeItem = { kind: 'technology', id: 't-5', reference: 'TEC-5', name: '7-Zip' };
const ERP: TypeChangeItem = { kind: 'application', id: 'a-1', reference: 'APP-1', name: 'ERP' };

const preview = (item: TypeChangeItem, over: Partial<TypeChangePreview> = {}): TypeChangePreview => ({
  ...item, new_name: null, joins: null, adds: null, joined_with: [], kept: { versions: 2, servers: 3, vulnerabilities: 1, applications: 0 }, hidden: {}, moved: {}, lost: {}, unlinked: { managed_documents: 0 },
  deployments: 0, to_complete: [], new_reference: 'UTI-4', refusals: [], undoable: true, ...over,
});
const changed = (item: TypeChangeItem, to: TypeChangeItem): TypeChangeResult['changed'][number] => ({ ...to, from: item });
const answers = (previews: TypeChangePreview[], ...results: Array<Partial<TypeChangeResult>>) => {
  const left = [...results];
  post.mockImplementation(async (url: string) => ({
    data: url === '/software-types/preview' ? { items: previews } : { changed: [], refused: [], undo: [], ...left.shift() },
  }));
};

function open(items: TypeChangeItem[], list = false) {
  const onChanged = vi.fn();
  const onUndone = vi.fn();
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <NotifyProvider><ChangeTypeButton items={items} list={list} onChanged={onChanged} onUndone={onUndone} /></NotifyProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: /^Change type/ }));
  return { onChanged, onUndone, dialog: screen.getByRole('dialog') };
}
const row = (dialog: HTMLElement, label: string) => within(dialog).getByText(label).nextElementSibling?.textContent;

describe('ChangeTypeButton', () => {
  beforeEach(() => {
    post.mockReset();
    rights.levels = { infrastructure: ALL, applications: ALL };
  });

  it('says what a utility keeps and hides, changes the type, and takes it back from the notice', async () => {
    answers([preview(PAPERCUT, { hidden: { family: 1, hosting_type: 1, owners: 2, contracts: 0, budget_lines: null } })],
      { changed: [changed(PAPERCUT, { kind: 'utility', id: 't-4', reference: 'UTI-4', name: 'PaperCut' })], undo: [{ to: 'technology', items: [{ kind: 'utility', id: 't-4' }] }] },
      { changed: [changed(PAPERCUT, PAPERCUT)] });
    const { dialog, onChanged, onUndone } = open([PAPERCUT]);
    expect(within(dialog).getByRole('radio', { name: /Technology.*current type/ })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('radio', { name: /Utility/ }));
    await within(dialog).findByText('No longer shown on its page');
    expect(row(dialog, 'Kept')).toBe('2 versions, 3 servers, 1 vulnerability and your decisions, history');
    expect(row(dialog, 'No longer shown on its page')).toBe('family, hosting type, owners (2), other links you cannot see');
    expect(row(dialog, 'Lost')).toBe('Nothing');
    expect(row(dialog, 'Reference')).toBe('TEC-4 becomes UTI-4. Old links lead to it.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change to utility' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenLastCalledWith('/software-types/change', { to: 'utility', items: [{ kind: 'technology', id: 't-4' }] });
    expect(await screen.findByText('PaperCut is now a utility: UTI-4.')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(onUndone).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenLastCalledWith('/software-types/change', { to: 'technology', items: [{ kind: 'utility', id: 't-4' }] });
  });

  it('names the application a record joins, and says that it is for good', async () => {
    answers([preview(PAPERCUT, { joins: { id: 'a-7', reference: 'APP-7', name: 'PaperCut' }, hidden: { notes: 1, family: 1 }, new_reference: 'APP-7', undoable: false })],
      { changed: [changed(PAPERCUT, { kind: 'application', id: 'a-7', reference: 'APP-7', name: 'PaperCut' })] });
    const { dialog, onChanged } = open([PAPERCUT]);
    fireEvent.click(within(dialog).getByRole('radio', { name: /Application/ }));
    expect(await within(dialog).findByText('The application is already there: this change cannot be undone.')).toBeInTheDocument();
    expect(row(dialog, 'Joins')).toBe('APP-7 PaperCut, which has this name and keeps its own fields');
    expect(row(dialog, 'No longer shown on its page')).toBe('notes, family');
    expect(row(dialog, 'Reference')).toBe('TEC-4 becomes APP-7. Old links lead to it.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change to application' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('says before that a deleted application does not come back, asks a family, and offers no Undo', async () => {
    answers([preview(ERP, { lost: { instances: 2, suites: 0 }, moved: { owners: 1 }, to_complete: ['family'], new_reference: null, undoable: false })],
      { changed: [changed(ERP, { kind: 'technology', id: 't-9', reference: 'TEC-9', name: 'ERP' })] });
    const { dialog, onChanged } = open([ERP]);
    fireEvent.click(within(dialog).getByRole('radio', { name: /Technology/ }));
    expect(await within(dialog).findByText('The application is deleted: this change cannot be undone.')).toBeInTheDocument();
    expect(row(dialog, 'Lost')).toMatch(/^deployments and environments \(2\), the fields specific to applications/);
    const save = within(dialog).getByRole('button', { name: 'Change to technology' });
    expect(save).toBeDisabled();
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Family' }));
    // An operating system is never the software of an application.
    expect(screen.queryByRole('option', { name: 'Operating system' })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: 'Database' }));
    fireEvent.click(save);
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(post).toHaveBeenLastCalledWith('/software-types/change', { to: 'technology', items: [{ kind: 'application', id: 'a-1', family: 'database' }] });
    expect(await screen.findByText('ERP is now a technology: TEC-9.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('asks the family of the utility that has none, and leaves the other its own', async () => {
    const [zip, papercut] = [ZIP, PAPERCUT].map((item) => ({ ...item, kind: 'utility' as const }));
    answers([preview(zip), preview(papercut, { to_complete: ['family'] })],
      { changed: [changed(zip, ZIP), changed(papercut, PAPERCUT)], undo: [{ to: 'utility', items: [{ kind: 'technology', id: 't-5' }] }] });
    const { dialog, onChanged } = open([zip, papercut], true);
    fireEvent.click(within(dialog).getByRole('radio', { name: /Technology/ }));
    fireEvent.mouseDown(await within(dialog).findByRole('combobox', { name: 'Family' }));
    expect(within(dialog).getByText('For TEC-4 PaperCut')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Database' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change to technology' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(post).toHaveBeenLastCalledWith('/software-types/change', { to: 'technology', items: [{ kind: 'utility', id: 't-5' }, { kind: 'utility', id: 't-4', family: 'database' }] });
  });

  it('says that applications of one software become one record, under its name, and counts what it keeps once', async () => {
    const [site, intranet]: TypeChangeItem[] = [{ kind: 'application', id: 'a-1', reference: 'APP-1', name: 'Public site' }, { kind: 'application', id: 'a-2', reference: 'APP-2', name: 'Intranet' }];
    const shared = (item: TypeChangeItem, other: TypeChangeItem) => preview(item, { new_name: 'WordPress', joined_with: [{ id: other.id, reference: other.reference, name: other.name }], undoable: false });
    answers([shared(site, intranet), shared(intranet, site)]);
    const { dialog } = open([site, intranet], true);
    fireEvent.click(within(dialog).getByRole('radio', { name: /Utility/ }));
    await within(dialog).findByText('One record');
    expect(row(dialog, 'One record')).toBe('Public site, Intranet are the same software and become one record: UTI-4.');
    expect(row(dialog, 'Name')).toBe('Public site becomes WordPress, Intranet becomes WordPress');
    expect(row(dialog, 'Kept')).toBe('2 versions, 3 servers, 1 vulnerability and your decisions');
  });

  it('says that a technology replaces no other any more once it is an application', async () => {
    answers([preview(PAPERCUT, { lost: { replacement_of: 2 }, new_reference: null })]);
    const { dialog } = open([PAPERCUT]);
    fireEvent.click(within(dialog).getByRole('radio', { name: /Application/ }));
    await within(dialog).findByText('Lost');
    expect(row(dialog, 'Lost')).toBe('role as the replacement of other technologies (2)');
    expect(within(dialog).queryByText('Name')).toBeNull();
  });

  it('changes the records that can be, and names the others with the reason', async () => {
    answers([preview(PAPERCUT, { refusals: [{ reason: 'declared_by', count: 2 }] }), preview(ZIP)],
      { changed: [changed(ZIP, { kind: 'application', id: 'a-7', reference: 'APP-7', name: '7-Zip' })] });
    const { dialog } = open([PAPERCUT, ZIP], true);
    expect(within(dialog).getByRole('heading', { name: 'Change the type of 2 records' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('radio', { name: /Application/ }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe('This record keeps its type:TEC-4 PaperCut · 2 applications declare it: remove these links first.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change to application' }));
    expect(await screen.findByText('7-Zip is now an application: APP-7. 1 keeps its type.')).toBeInTheDocument();
    expect(post).toHaveBeenLastCalledWith('/software-types/change', { to: 'application', items: [{ kind: 'technology', id: 't-5' }] });
  });

  it('follows the rights: no application to make without them, and no button on one that may not be deleted', () => {
    rights.levels = { infrastructure: ALL, applications: ['reader'] };
    const { dialog } = open([PAPERCUT]);
    expect(within(dialog).queryByRole('radio', { name: /Application/ })).toBeNull();
    rights.levels = { infrastructure: ALL, applications: ['reader', 'member'] };
    render(<QueryClientProvider client={new QueryClient()}><div data-testid="application"><ChangeTypeButton items={[ERP]} onChanged={vi.fn()} /></div></QueryClientProvider>);
    expect(screen.getByTestId('application')).toBeEmptyDOMElement();
  });
});
