import '../../i18n';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import RelationAddPicker, { type RelationOption } from './RelationAddPicker';

const ROWS: RelationOption[] = [
  { id: 't-1', label: 'PostgreSQL', ref: 'TECH-1' },
  { id: 't-2', label: 'Redis', ref: 'TECH-2' },
];

function renderPicker(props: Partial<React.ComponentProps<typeof RelationAddPicker>> = {}) {
  const anchor = document.createElement('button');
  document.body.appendChild(anchor);
  const search = vi.fn(async (q: string) => ROWS.filter((row) => row.label.toLowerCase().includes(q.toLowerCase())));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onPick = vi.fn();
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <RelationAddPicker
          anchorEl={anchor}
          searchKey="test"
          search={search}
          excludeIds={new Set()}
          placeholder="Search"
          ariaLabel="Search"
          onPick={onPick}
          onClose={vi.fn()}
          {...props}
        />
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return { onPick, search };
}

const optionTexts = () => screen.getAllByRole('option').map((option) => option.textContent);

describe('RelationAddPicker', () => {
  it('lists the matches alone without an action row, as the Relations sections use it', async () => {
    renderPicker();
    await waitFor(() => expect(optionTexts()).toEqual(['TECH-1PostgreSQL', 'TECH-2Redis']));
  });

  it('shows a name the ellipsis cuts whole on hover, in the app tooltip, and nothing on a name that fits', async () => {
    const LONG = 'Cheese Production Management › Quality Control & Certification';
    renderPicker({ search: async () => [{ id: 'p-1', label: LONG }, { id: 'p-2', label: 'Sales' }] });
    const long = await screen.findByText(LONG);
    // No browser tooltip: MUI leaves an empty title at most.
    expect(long.getAttribute('title') ?? '').toBe('');
    const widths = (element: HTMLElement, scroll: number, client: number) => {
      Object.defineProperty(element, 'scrollWidth', { configurable: true, value: scroll });
      Object.defineProperty(element, 'clientWidth', { configurable: true, value: client });
    };
    const short = screen.getByText('Sales');
    widths(short, 40, 300);
    fireEvent.mouseEnter(short);
    fireEvent.mouseOver(short);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseLeave(short);
    widths(long, 520, 300);
    fireEvent.mouseEnter(long);
    fireEvent.mouseOver(long);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(LONG);
  });

  // Lot A1 of 26.11.9: the contacts of a contract or a budget line end the list with "create".
  it('ends the list with the action row, also when the search finds nothing, and hands it the text typed', async () => {
    const onChoose = vi.fn();
    const label = vi.fn((text: string) => (text ? `Create "${text}"` : 'New'));
    renderPicker({ action: { label, onChoose } });
    await waitFor(() => expect(optionTexts()).toEqual(['TECH-1PostgreSQL', 'TECH-2Redis', 'New']));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search' }), { target: { value: 'Mongo' } });
    await waitFor(() => expect(optionTexts()).toEqual(['Create "Mongo"']));
    expect(screen.queryByText('No results')).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: 'Create "Mongo"' }));
    expect(onChoose).toHaveBeenCalledWith('Mongo');
  });

  it('closes when the one record there was to add was created from the empty list and linked meanwhile', async () => {
    let rows: RelationOption[] = [];
    const onClose = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    const picker = (linked: string[]) => (
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={client}>
          <RelationAddPicker anchorEl={anchor} searchKey="empty" search={async () => rows} excludeIds={new Set(linked)} emptyList={<span>No line yet</span>}
            placeholder="Search" ariaLabel="Search" onPick={vi.fn()} onClose={onClose} />
        </QueryClientProvider>
      </ThemeProvider>
    );
    const { rerender } = render(picker([]));
    expect(await screen.findByText('No line yet')).toBeInTheDocument();
    rows = [{ id: 'l1', label: 'Monitoring' }];
    await act(async () => { await client.invalidateQueries(); });
    expect(onClose).not.toHaveBeenCalled();
    rerender(picker(['l1']));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('leaves the action row out when its label says so', async () => {
    renderPicker({ action: { label: () => null, onChoose: vi.fn() } });
    await waitFor(() => expect(optionTexts()).toEqual(['TECH-1PostgreSQL', 'TECH-2Redis']));
  });

  it('reaches the action row from the keyboard: arrow down into the list, down to the last row, Enter', async () => {
    const onChoose = vi.fn();
    const { onPick } = renderPicker({ action: { label: (text) => (text ? `Create "${text}"` : 'New'), onChoose } });
    const field = screen.getByRole('combobox', { name: 'Search' });
    await screen.findByRole('option', { name: 'New' });
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: 'TECH-1PostgreSQL' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' });
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: 'New' })).toHaveFocus();
    await act(async () => { fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Enter' }); });
    expect(onChoose).toHaveBeenCalledWith('');
    expect(onPick).not.toHaveBeenCalled();
  });

  it('takes the action with Enter in the field when nothing matches', async () => {
    const onChoose = vi.fn();
    renderPicker({ action: { label: (text) => (text ? `Create "${text}"` : 'New'), onChoose } });
    const field = screen.getByRole('combobox', { name: 'Search' });
    fireEvent.change(field, { target: { value: 'Mongo' } });
    await screen.findByRole('option', { name: 'Create "Mongo"' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onChoose).toHaveBeenCalledWith('Mongo');
  });

  it('ends the list with the kinds of record to create, named once, and chooses none by itself', async () => {
    const [task, project] = [vi.fn(), vi.fn()];
    renderPicker({ creations: { title: (text) => `Create "${text || 'Default'}"`, items: [{ key: 'task', label: 'New task', onChoose: task }, { key: 'project', label: 'New project', onChoose: project }] } });
    await waitFor(() => expect(optionTexts()).toEqual(['TECH-1PostgreSQL', 'TECH-2Redis', 'New task', 'New project']));
    expect(screen.getByText('Create "Default"')).toBeTruthy();
    const field = screen.getByRole('combobox', { name: 'Search' });
    fireEvent.change(field, { target: { value: 'Mongo' } });
    await screen.findByText('Create "Mongo"');
    await waitFor(() => expect(optionTexts()).toEqual(['New task', 'New project']));
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(task).not.toHaveBeenCalled();
    expect(screen.getByRole('option', { name: 'New task' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' });
    await act(async () => { fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Enter' }); });
    expect(project).toHaveBeenCalledWith('Mongo');
  });
});
