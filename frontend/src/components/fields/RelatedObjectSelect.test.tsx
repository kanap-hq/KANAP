import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { PropertyRow } from '../design';
import { drawerFieldValueSx } from '../../theme/formSx';
import RelatedObjectSelect from './RelatedObjectSelect';
import api from '../../api';

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../../api', () => ({ default: { get: vi.fn() } }));
const rights = vi.hoisted(() => ({ projectContributor: true, unread: [] as string[] }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: string) => (
      resource === 'portfolio_projects' && level === 'contributor' ? rights.projectContributor : !rights.unread.includes(resource)
    ),
  }),
}));
const enumProps = vi.hoisted(() => ({ current: null as null | { value: string; onChange: (value: string) => void; options: Array<{ label: string; value: string }> } }));
vi.mock('./EnumAutocomplete', () => ({ default: (props: any) => { enumProps.current = props; return null; } }));
const mocked = vi.mocked(api);
beforeEach(() => { mocked.get.mockReset(); rights.projectContributor = true; rights.unread = []; });

describe.each([
  ['opex'],
  ['capex'],
] as const)('task line picker, %s line', (nature) => {
  const relationType = 'spend_item';
  const pickedType = 'spend_item';
  it('searches the lines of both natures, displays the BL reference with the title and names a line of either nature spend_item', async () => {
    mocked.get.mockResolvedValue({ data: { items: [{ id: 'line-1', item_number: 127, product_name: 'Software', nature }] } } as never);
    const onChangeId = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={createAppTheme('light')}>
          <RelatedObjectSelect relationType={relationType} relationId={null} onChangeId={onChangeId} onChangeType={() => undefined} hideLabel />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(mocked.get).toHaveBeenCalledWith('/budget-lines/summary', { params: { limit: 50, q: undefined } }));
    expect(enumProps.current?.value).toBe('budget');
    fireEvent.mouseDown(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'BL-127 · Software' }));
    expect(onChangeId).toHaveBeenCalledWith('line-1', 'BL-127 · Software', pickedType);
    expect(mocked.get.mock.calls.every(([url]) => url === '/budget-lines/summary')).toBe(true);
  });
});

describe('related object type picker', () => {
  it('offers one budget choice, held as an OPEX line until a line is picked', () => {
    mocked.get.mockResolvedValue({ data: { items: [] } } as never);
    const onChangeType = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={createAppTheme('light')}>
          <RelatedObjectSelect relationType={null} relationId={null} onChangeId={() => undefined} onChangeType={onChangeType} />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    expect(enumProps.current?.options.filter((option) => option.value === 'budget')).toHaveLength(1);
    enumProps.current?.onChange('budget');
    expect(onChangeType).toHaveBeenCalledWith('spend_item');
  });

  it('names every type and the search field through i18n', async () => {
    mocked.get.mockResolvedValue({ data: { items: [] } } as never);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={createAppTheme('light')}>
          <RelatedObjectSelect relationType="project" relationId={null} onChangeId={() => undefined} onChangeType={() => undefined} />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    expect(enumProps.current?.options.map((option) => option.label)).toEqual([
      'relatedObject.types.standalone',
      'relatedObject.types.project',
      'relatedObject.types.budgetLine',
      'relatedObject.types.contract',
      'relatedObject.types.incident',
    ]);
    expect(screen.getByText('relatedObject.types.project')).toBeTruthy();
    expect(screen.getByPlaceholderText('filters.search')).toBeTruthy();
  });
});

describe('the types of a person who does not read every module', () => {
  it.each([
    [null, ['__standalone__', 'project']],
    ['contract', ['__standalone__', 'project', 'contract']],
  ] as const)('offers the modules they read, and the type the task has (%s)', (relationType, offered) => {
    rights.unread = ['budget', 'contracts', 'incidents'];
    mocked.get.mockResolvedValue({ data: { items: [] } } as never);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={createAppTheme('light')}>
          <RelatedObjectSelect relationType={relationType} relationId={null} onChangeId={() => undefined} onChangeType={() => undefined} />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    expect(enumProps.current?.options.map((option) => option.value)).toEqual(offered);
  });
});

describe('the record field', () => {
  it('keeps its own title when the caller titles the pair', () => {
    mocked.get.mockResolvedValue({ data: { items: [] } } as never);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={createAppTheme('light')}>
          {/* The row of the task panel: it hides the titles of the fields it holds. */}
          <PropertyRow label="Related to" valueSx={drawerFieldValueSx}>
            <RelatedObjectSelect relationType="project" relationId={null} onChangeId={() => undefined} onChangeType={() => undefined} hideLabel />
          </PropertyRow>
        </ThemeProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText('relatedObject.types.project')).toBeVisible();
    expect(screen.queryByText('labels.relatedTo')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'relatedObject.types.project' })).toBeTruthy();
  });
});

describe('task project picker', () => {
  function renderProjectPicker(onChangeId = vi.fn()) {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={createAppTheme('light')}>
          <RelatedObjectSelect relationType="project" relationId={null} onChangeId={onChangeId} onChangeType={() => undefined} hideLabel />
        </ThemeProvider>
      </QueryClientProvider>,
    );
  }

  it('offers only the projects the person contributes to', async () => {
    mocked.get.mockResolvedValue({ data: { items: [{ id: 'p-1', name: 'Cellar' }] } } as never);
    renderProjectPicker();
    await waitFor(() => expect(mocked.get).toHaveBeenCalledWith('/portfolio/projects', { params: { limit: 50, q: undefined, access: 'contributor' } }));
    fireEvent.mouseDown(screen.getByRole('combobox'));
    expect(await screen.findByRole('option', { name: 'Cellar' })).toBeTruthy();
  });

  it('distinguishes namesakes by reference and passes the original name and id', async () => {
    mocked.get.mockResolvedValue({ data: { items: [
      { id: 'p-1', name: 'Cellar', item_number: 4 },
      { id: 'p-2', name: 'Cellar', item_number: 7 },
    ] } } as never);
    const changed = vi.fn();
    renderProjectPicker(changed);
    fireEvent.mouseDown(screen.getByRole('combobox'));
    expect(await screen.findByRole('option', { name: 'PRJ-4 · Cellar' })).toBeVisible();
    fireEvent.click(screen.getByRole('option', { name: 'PRJ-7 · Cellar' }));
    expect(changed).toHaveBeenCalledWith('p-2', 'Cellar', 'project');
  });

  it('offers no project to a person who only reads projects', async () => {
    rights.projectContributor = false;
    mocked.get.mockResolvedValue({ data: { items: [{ id: 'p-1', name: 'Cellar' }] } } as never);
    renderProjectPicker();
    fireEvent.mouseDown(screen.getByRole('combobox'));
    await waitFor(() => expect(screen.queryByRole('option', { name: 'Cellar' })).toBeNull());
    expect(mocked.get).not.toHaveBeenCalledWith('/portfolio/projects', expect.anything());
  });
});

describe.each([
  ['project', '/portfolio/projects', { id: 'r-1', name: 'Alpha', item_number: 4 }, 'PRJ-4 · Alpha', { id: 'r-2', name: 'Beta', item_number: 7 }, 'PRJ-7 · Beta'],
  ['spend_item', '/budget-lines/summary', { id: 'r-1', product_name: 'Alpha', item_number: 4 }, 'BL-4 · Alpha', { id: 'r-2', product_name: 'Beta', item_number: 7 }, 'BL-7 · Beta'],
  ['contract', '/contracts', { id: 'r-1', name: 'Alpha' }, 'Alpha', { id: 'r-2', name: 'Beta' }, 'Beta'],
  ['incident', '/incidents', { id: 'r-1', item_number: 4, title: 'Alpha' }, 'INC-4 · Alpha', { id: 'r-2', item_number: 7, title: 'Beta' }, 'INC-7 · Beta'],
] as const)('searching another %s from a linked one', (relationType, url, linked, linkedLabel, other, otherLabel) => {
  /** Opens the field on the linked record and types "Beta", whose answer waits for `answer`. */
  async function typeBeta(items: unknown[] = [other], save?: (setId: (id: string) => void) => void) {
    let answer = () => undefined as void;
    mocked.get.mockImplementation((async (_url: string, config: { params: { q?: string } }) => {
      if (!config.params.q) return { data: { items: [linked] } };
      await new Promise<void>((resolve) => { answer = resolve; });
      return { data: { items } };
    }) as never);
    const onChangeId = vi.fn();
    function Task() {
      const [id, setId] = useState('r-1');
      return (
        <RelatedObjectSelect
          relationType={relationType}
          relationId={id}
          relationName={id === 'r-1' ? 'Alpha' : 'Beta'}
          onChangeId={(...args) => { onChangeId(...args); save?.(setId); }}
          onChangeType={() => undefined}
          hideLabel
        />
      );
    }
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={createAppTheme('light')}>
          <Task />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    const input = await screen.findByDisplayValue(linkedLabel) as HTMLInputElement;
    input.focus();
    fireEvent.mouseDown(input);
    fireEvent.change(input, { target: { value: 'Beta' } });
    await waitFor(() => expect(mocked.get).toHaveBeenCalledWith(url, { params: expect.objectContaining({ q: 'Beta' }) }));
    return { input, onChangeId, answer: () => act(async () => { answer(); }) };
  }

  it('keeps the typed text while the list loads and offers what it found', async () => {
    const { input, onChangeId, answer } = await typeBeta();
    expect(input.value).toBe('Beta');
    await answer();
    const option = await screen.findByRole('option', { name: otherLabel });
    expect(input.value).toBe('Beta');
    fireEvent.click(option);
    expect(onChangeId).toHaveBeenCalledWith('r-2', expect.any(String), relationType);
  });

  it('keeps the typed text when the linked record is among the matches', async () => {
    const { input, answer } = await typeBeta([{ ...linked }, other]);
    await answer();
    await screen.findByRole('option', { name: otherLabel });
    expect(input.value).toBe('Beta');
  });

  it('gives the linked record back whole when the save of another one is refused', async () => {
    let refuse = () => undefined as void;
    const { input, answer } = await typeBeta(undefined, (setId) => { setId('r-2'); refuse = () => setId('r-1'); });
    await answer();
    fireEvent.click(await screen.findByRole('option', { name: otherLabel }));
    await waitFor(() => expect(input.value).toBe(otherLabel));
    act(() => refuse());
    expect(input.value).toBe(linkedLabel);
  });

  it.each(['Escape', 'leaving the field'])('gives the linked record back on %s', async (how) => {
    const { input, onChangeId, answer } = await typeBeta();
    await answer();
    await screen.findByRole('option', { name: otherLabel });
    if (how === 'Escape') fireEvent.keyDown(input, { key: 'Escape' });
    else act(() => input.blur());
    expect(input.value).toBe(linkedLabel);
    expect(screen.queryByRole('option')).toBeNull();
    expect(onChangeId).not.toHaveBeenCalled();
    // The next opening lists everything again.
    fireEvent.mouseDown(input);
    expect(await screen.findByRole('option', { name: linkedLabel })).toBeTruthy();
  });
});
