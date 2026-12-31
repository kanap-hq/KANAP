import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import { NotifyProvider } from '../notify/NotifyProvider';
import SameProductLine, { type SameProduct } from './SameProductLine';

const post = vi.fn();
vi.mock('../../api', () => ({ default: { get: vi.fn(async () => ({ data: {} })), post: (...args: any[]) => post(...args) } }));
const rights = { levels: {} as Record<string, string[]> };
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: (resource: string, level: string) => (rights.levels[resource] ?? []).includes(level) }) }));
vi.mock('../../hooks/useItOpsEnumOptions', () => ({ default: () => ({ byField: { technologyFamily: [] } }) }));

const PRTG: SameProduct = { kind: 'technology', id: 't-43', reference: 'TEC-43', name: 'PRTG Network Monitor', servers: 1 };
const PREVIEW = {
  kind: 'technology', id: 't-43', reference: 'TEC-43', name: 'PRTG Network Monitor', new_name: null, joins: { id: 'a-26', reference: 'APP-26', name: 'PRTG' }, adds: { versions: 0, servers: 1 }, joined_with: [],
  kept: { versions: 1, servers: 2, vulnerabilities: 8, applications: 0 }, hidden: {}, moved: {}, lost: { history: 1, decisions: 2 }, unlinked: { managed_documents: 0 },
  deployments: 1, to_complete: [], new_reference: 'APP-26', refusals: [], undoable: false,
};

const show = (record: SameProduct = PRTG) => render(
  <ThemeProvider theme={createAppTheme('light')}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><NotifyProvider><SameProductLine record={record} applicationId="a-26" /></NotifyProvider></MemoryRouter>
    </QueryClientProvider>
  </ThemeProvider>,
);
const row = (dialog: HTMLElement, label: string) => within(dialog).getByText(label).nextElementSibling?.textContent;

describe('SameProductLine', () => {
  beforeEach(() => {
    post.mockReset();
    post.mockImplementation(async (url: string) => ({
      data: url === '/software-types/preview' ? { items: [PREVIEW] }
        : { changed: [{ kind: 'application', id: 'a-26', reference: 'APP-26', name: 'PRTG', from: { kind: 'technology', id: 't-43', reference: 'TEC-43' } }], refused: [], undo: [] },
    }));
    rights.levels = { infrastructure: ['reader', 'member'], applications: ['reader', 'member'] };
  });

  it('names the duplicate, says what the merge does, and merges it into this application', async () => {
    show();
    expect(screen.getByTestId('same-product').textContent).toContain('TEC-43 PRTG Network Monitor is the same product, on 1 server.');
    expect(screen.getByRole('link', { name: 'TEC-43 PRTG Network Monitor' })).toHaveAttribute('href', '/it/technologies/TEC-43');
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Merge PRTG Network Monitor into this application')).toBeInTheDocument();
    expect(within(dialog).queryByRole('radio')).toBeNull();
    await within(dialog).findByText('Joins');
    expect(post).toHaveBeenLastCalledWith('/software-types/preview', { to: 'application', items: [{ kind: 'technology', id: 't-43' }], application: 'a-26' });
    expect(row(dialog, 'Joins')).toBe('APP-26 PRTG, which already tracks this software and keeps its own fields');
    expect(row(dialog, 'Added')).toBe('1 server');
    expect(row(dialog, 'Kept')).toBe('1 version, 2 servers, 8 vulnerabilities and your decisions');
    expect(row(dialog, 'Lost')).toBe('history, decisions on vulnerabilities, where the application has others (2)');
    expect(row(dialog, 'Reference')).toBe('TEC-43 becomes APP-26. Old links lead to it.');
    expect(within(dialog).getByText('A merge cannot be undone.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(post).toHaveBeenLastCalledWith('/software-types/change', { to: 'application', items: [{ kind: 'technology', id: 't-43' }], application: 'a-26' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('The records are merged into APP-26.')).toBeInTheDocument();
  });

  it('says when old links lead nowhere any more, and leaves out a server count of zero', async () => {
    PREVIEW.lost = { history: 1, former_reference: 1 } as never;
    show({ ...PRTG, servers: 0 });
    expect(screen.getByTestId('same-product').textContent).toContain('is the same product.');
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Reference');
    expect(row(dialog, 'Reference')).toBe('TEC-43 disappears into APP-26. Old links no longer lead anywhere.');
  });

  it('is for whoever may change a type', () => {
    rights.levels = { infrastructure: ['reader', 'member'], applications: ['reader'] };
    show();
    expect(screen.queryByTestId('same-product')).toBeNull();
  });
});
