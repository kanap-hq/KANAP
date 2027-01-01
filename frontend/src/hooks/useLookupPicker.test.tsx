import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../config/ThemeContext';

vi.mock('react-i18next', () => {
  const translation = {
    t: (key: string, options?: { name?: string }) => (options?.name ? `${key} ${options.name}` : key),
    i18n: { language: 'en', resolvedLanguage: 'en' },
  };
  return { useTranslation: () => translation };
});
vi.mock('../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const auth = vi.hoisted(() => ({ canCreateSupplier: false }));
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: string) => (
      auth.canCreateSupplier && resource === 'suppliers' && (level === 'member' || level === 'manager')
    ),
  }),
}));

import api from '../api';
import SupplierSelect from '../components/fields/SupplierSelect';
import { fetchLookupByIds } from './useLookupPicker';

const apiGet = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;
const apiPost = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;

/** 1,500 suppliers, as on the perf tenant: the old picker only ever saw the first 1,000. */
const SUPPLIERS = Array.from({ length: 1500 }, (_, i) => ({
  id: `sup-${String(i + 1).padStart(4, '0')}`,
  name: i === 1299 ? 'Société Générale Informatique' : `Supplier ${String(i + 1).padStart(4, '0')}`,
  erp_supplier_id: null,
  status: 'enabled',
}));
const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

type Call = { url: string; params: Record<string, unknown>; signal?: AbortSignal };
let calls: Call[];

function serveLookup() {
  apiGet.mockImplementation(async (url: string, config?: { params?: Record<string, unknown>; signal?: AbortSignal }) => {
    const params = config?.params ?? {};
    calls.push({ url, params, signal: config?.signal });
    if (url !== '/suppliers/lookup') throw new Error(`unexpected ${url}`);
    if (params.ids) {
      const ids = String(params.ids).split(',');
      return { data: { items: SUPPLIERS.filter((s) => ids.includes(s.id)), has_more: false } };
    }
    const q = fold(String(params.q ?? ''));
    const limit = Number(params.limit);
    const matches = SUPPLIERS.filter((s) => fold(s.name).includes(q));
    return { data: { items: matches.slice(0, limit), has_more: matches.length > limit } };
  });
}

function renderSelect(props: Partial<React.ComponentProps<typeof SupplierSelect>> = {}) {
  const onChange = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <SupplierSelect label="" value={null} onChange={onChange} {...props} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { onChange, client };
}

/** Opens the list the way a user does: focus, then press on the field. */
function openList(input: HTMLElement) {
  act(() => { input.focus(); });
  fireEvent.mouseDown(input);
}

const searches = () => calls.filter((c) => c.url === '/suppliers/lookup' && !c.params.ids);

describe('useLookupPicker (through SupplierSelect)', () => {
  beforeEach(() => {
    calls = [];
    auth.canCreateSupplier = false;
    apiGet.mockReset();
    apiPost.mockReset();
    serveLookup();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('opening the list does not update the picker while the autocomplete renders', async () => {
    const errors: unknown[][] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      errors.push(args);
    });
    renderSelect();
    openList(screen.getByRole('combobox'));
    await screen.findAllByRole('option');
    spy.mockRestore();
    const rendering = errors.filter((args) => args.some((arg) => String(arg).includes('while rendering')));
    expect(rendering).toEqual([]);
  });

  it('reads nothing on mount, and the first page when the list opens', async () => {
    renderSelect();
    const input = screen.getByRole('combobox');
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(calls).toHaveLength(0);

    openList(input);
    await waitFor(() => expect(searches()).toHaveLength(1));
    expect(searches()[0].params).toEqual({ limit: 30 });
    expect(await screen.findAllByRole('option')).toHaveLength(30);
  });

  it('searches once per pause in typing (250 ms), not per keystroke', async () => {
    renderSelect();
    const input = screen.getByRole('combobox');
    openList(input);
    await waitFor(() => expect(searches()).toHaveLength(1));

    for (const text of ['s', 'so', 'soc', 'soci']) fireEvent.change(input, { target: { value: text } });
    await waitFor(() => expect(searches().some((c) => c.params.q === 'soci')).toBe(true));
    // The intermediate texts never reached the server.
    expect(searches().map((c) => c.params.q)).toEqual([undefined, 'soci']);
  });

  it('finds a supplier far beyond the old 1,000-row cap, accents ignored, and returns its id', async () => {
    const { onChange } = renderSelect();
    const input = screen.getByRole('combobox');
    openList(input);
    fireEvent.change(input, { target: { value: 'societe gen' } });
    const option = await screen.findByRole('option', { name: 'Société Générale Informatique' });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.click(option);
    expect(onChange).toHaveBeenCalledWith('sup-1300');
    // The picked label stays without reading the supplier again.
    expect(input).toHaveValue('Société Générale Informatique');
    expect(calls.filter((c) => c.params.ids)).toHaveLength(0);
  });

  it('cancels a search the user typed past', async () => {
    let release: () => void = () => undefined;
    apiGet.mockImplementation(async (url: string, config?: { params?: Record<string, unknown>; signal?: AbortSignal }) => {
      calls.push({ url, params: config?.params ?? {}, signal: config?.signal });
      if (config?.params?.q === 'slow') await new Promise<void>((resolve) => { release = resolve; });
      return { data: { items: [], has_more: false } };
    });
    renderSelect();
    const input = screen.getByRole('combobox');
    openList(input);
    fireEvent.change(input, { target: { value: 'slow' } });
    await waitFor(() => expect(searches().some((c) => c.params.q === 'slow')).toBe(true));
    const slow = searches().find((c) => c.params.q === 'slow')!;
    expect(slow.signal?.aborted).toBe(false);

    fireEvent.change(input, { target: { value: 'slower' } });
    await waitFor(() => expect(searches().some((c) => c.params.q === 'slower')).toBe(true));
    expect(slow.signal?.aborted).toBe(true);
    release();
  });

  /** The next searches wait until the test answers them (`answer()`), as on a slow server. */
  function holdSearches() {
    const served = apiGet.getMockImplementation()! as (...args: any[]) => any;
    let answer: () => void = () => undefined;
    apiGet.mockImplementation(async (url: string, config?: { params?: Record<string, unknown>; signal?: AbortSignal }) => {
      if (!config?.params?.ids) await new Promise<void>((resolve) => { answer = resolve; });
      return served(url, config);
    });
    return () => answer();
  }
  const optionNames = () => screen.queryAllByRole('option').map((option) => option.textContent);

  it('while the next page loads, lists only the previous matches that still hold the typed text', async () => {
    renderSelect();
    const input = screen.getByRole('combobox');
    openList(input);
    fireEvent.change(input, { target: { value: 'supplier 14' } });
    // Supplier 1400 to 1429: the first page of "supplier 14".
    await waitFor(() => expect(optionNames()).toHaveLength(30));
    const answer = holdSearches();

    fireEvent.change(input, { target: { value: 'supplier 142' } });
    // At once, before the pause in typing and while the next page loads: the rows that still match.
    const expected = Array.from({ length: 10 }, (_, i) => `Supplier ${1420 + i}`);
    expect(optionNames()).toEqual(expected);
    // The request is out (held): the rows shown are still the previous page's, narrowed.
    await waitFor(() => expect(apiGet.mock.calls.some(([, config]) => config?.params?.q === 'supplier 142')).toBe(true));
    expect(optionNames()).toEqual(expected);
    answer();
  });

  it('narrows a pending list the way the server folds the text (accents, case)', async () => {
    renderSelect();
    const input = screen.getByRole('combobox');
    openList(input);
    fireEvent.change(input, { target: { value: 'soc' } });
    expect(await screen.findByRole('option', { name: 'Société Générale Informatique' })).toBeInTheDocument();
    const answer = holdSearches();
    fireEvent.change(input, { target: { value: 'SOCIETE gen' } });
    expect(optionNames()).toEqual(['Société Générale Informatique']);
    // A text it no longer matches: nothing left to pick by mistake (Enter, a click) until the answer.
    fireEvent.change(input, { target: { value: 'societe x' } });
    expect(optionNames()).toEqual([]);
    answer();
  });

  it('ends a page that does not hold every match with a hint to type more', async () => {
    renderSelect();
    const input = screen.getByRole('combobox');
    openList(input);
    await waitFor(() => expect(optionNames()).toHaveLength(30));
    // 1,500 suppliers, 30 shown.
    expect(screen.getByText('selects.moreResults')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'societe gen' } });
    // Pending: the hint belongs to the previous page, it goes at once.
    expect(screen.queryByText('selects.moreResults')).toBeNull();
    await waitFor(() => expect(optionNames()).toEqual(['Société Générale Informatique']));
    expect(screen.queryByText('selects.moreResults')).toBeNull();
  });

  it("shows the chosen supplier's label from the caller, without any request", async () => {
    renderSelect({ value: 'sup-1300', selectedOption: SUPPLIERS[1299] });
    expect(screen.getByRole('combobox')).toHaveValue('Société Générale Informatique');
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(calls).toHaveLength(0);
  });

  it('reads the label of a chosen supplier it is not given, by id, once', async () => {
    renderSelect({ value: 'sup-1450' });
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('Supplier 1450'));
    expect(calls).toEqual([expect.objectContaining({ url: '/suppliers/lookup', params: { ids: 'sup-1450' } })]);
  });

  it('keeps what the user types while the chosen value\'s label is still loading', async () => {
    let answerLabel: () => void = () => undefined;
    const served = apiGet.getMockImplementation()! as (...args: any[]) => any;
    apiGet.mockImplementation(async (url: string, config?: { params?: Record<string, unknown>; signal?: AbortSignal }) => {
      if (config?.params?.ids) await new Promise<void>((resolve) => { answerLabel = resolve; });
      return served(url, config);
    });
    renderSelect({ value: 'sup-1450' });
    const input = screen.getByRole('combobox');
    expect(input).toHaveValue('…');
    openList(input);
    fireEvent.change(input, { target: { value: 'supp' } });
    // Renders follow (the search, its answer): the pending value keeps its identity, the text stays.
    await waitFor(() => expect(searches().some((c) => c.params.q === 'supp')).toBe(true));
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(0));
    expect(input).toHaveValue('supp');
    answerLabel();
  });

  it('does not list the chosen value while its label loads: the open list shows the results only', async () => {
    let answerLabel: () => void = () => undefined;
    const served = apiGet.getMockImplementation()! as (...args: any[]) => any;
    apiGet.mockImplementation(async (url: string, config?: { params?: Record<string, unknown>; signal?: AbortSignal }) => {
      if (config?.params?.ids) await new Promise<void>((resolve) => { answerLabel = resolve; });
      return served(url, config);
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      renderSelect({ value: 'sup-1450' });
      const input = screen.getByRole('combobox');
      expect(input).toHaveValue('…');
      openList(input);
      // The blank search answers with its first page while the value's label stays held back.
      await screen.findByRole('option', { name: 'Supplier 0030' });
      const rows = screen.getAllByRole('option');
      expect(rows).toHaveLength(30);
      expect(rows.some((row) => (row.textContent ?? '').trim() === '')).toBe(false);
      expect(rows.some((row) => row.getAttribute('aria-selected') === 'true')).toBe(false);
      const invalid = [...warn.mock.calls, ...error.mock.calls]
        .map((call) => String(call[0]))
        .filter((text) => /invalid/i.test(text));
      expect(invalid).toEqual([]);
    } finally {
      answerLabel();
      warn.mockRestore();
      error.mockRestore();
    }
  });

  it('says a chosen value cannot be viewed when the server does not return it, asks once, and keeps the value', async () => {
    const { onChange } = renderSelect({ value: 'sup-gone' });
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('selects.valueUnavailable'));
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(calls.filter((c) => c.params.ids)).toHaveLength(1);
    // Opened and left without a pick: nothing is reported, so the record keeps what it holds.
    const input = screen.getByRole('combobox');
    openList(input);
    await screen.findByRole('option', { name: 'Supplier 0030' });
    fireEvent.keyDown(input, { key: 'Escape' });
    act(() => { input.blur(); });
    expect(onChange).not.toHaveBeenCalled();
    expect(input).toHaveValue('selects.valueUnavailable');
  });

  it('gives up on a label whose read fails twice, instead of loading forever', async () => {
    const served = apiGet.getMockImplementation()! as (...args: any[]) => any;
    apiGet.mockImplementation(async (url: string, config?: { params?: Record<string, unknown>; signal?: AbortSignal }) => {
      if (config?.params?.ids) {
        calls.push({ url, params: config.params });
        throw new Error('network');
      }
      return served(url, config);
    });
    renderSelect({ value: 'sup-1450' });
    expect(screen.getByRole('combobox')).toHaveValue('…');
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('selects.valueUnavailable'), { timeout: 4000 });
    // The first read and one retry.
    expect(calls.filter((c) => c.params.ids)).toHaveLength(2);
  });
});

describe('creating a supplier from the picker', () => {
  beforeEach(() => {
    calls = [];
    auth.canCreateSupplier = true;
    apiGet.mockReset();
    apiPost.mockReset();
    serveLookup();
  });

  const createLabel = (name: string) => `master-data:suppliers.createOption ${name}`;

  function renderField(onChange = vi.fn()) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    function Harness() {
      const [supplier, setSupplier] = React.useState<string | null>(null);
      const [contractName, setContractName] = React.useState('My contract');
      const [left, setLeft] = React.useState(false);
      React.useEffect(() => {
        let overlayOpen = false;
        const mark = (event: KeyboardEvent) => {
          if (event.key !== 'Escape') return;
          overlayOpen = !!document.querySelector('.MuiModal-root:not(.MuiModal-hidden), [role="dialog"]');
        };
        // The same rule as the record shell: Escape leaves the record only when no dialog is open.
        const onKey = (event: KeyboardEvent) => {
          if (event.key !== 'Escape') return;
          const target = event.target;
          const typing = target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
          if (typing || overlayOpen) return;
          setLeft(true);
        };
        window.addEventListener('keydown', mark, true);
        window.addEventListener('keydown', onKey);
        return () => {
          window.removeEventListener('keydown', mark, true);
          window.removeEventListener('keydown', onKey);
        };
      }, []);
      return (
        <>
          <input aria-label="contract name" value={contractName} onChange={(event) => setContractName(event.target.value)} />
          {left ? <div>left the record</div> : null}
          <SupplierSelect
            label=""
            value={supplier}
            onChange={(id) => {
              onChange(id);
              setSupplier(id);
            }}
          />
        </>
      );
    }
    render(
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <Harness />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    return { onChange, invalidate };
  }

  async function openAndType(text: string) {
    const input = screen.getByRole('combobox');
    openList(input);
    fireEvent.change(input, { target: { value: text } });
    return input;
  }

  it('offers the trimmed name once the search finds no exact match, and not while it loads', async () => {
    renderField();
    const input = screen.getByRole('combobox');
    openList(input);
    // Nothing typed: the first page, then the option to create a supplier whose name is still to type.
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(31));
    expect(screen.getAllByRole('option')[30]).toHaveAccessibleName('master-data:suppliers.newSupplierOption');
    expect(screen.queryByRole('option', { name: /createOption/ })).toBeNull();

    const served = apiGet.getMockImplementation()! as (...args: any[]) => any;
    let answer: () => void = () => undefined;
    apiGet.mockImplementation(async (url: string, config?: { params?: Record<string, unknown>; signal?: AbortSignal }) => {
      if (!config?.params?.ids) await new Promise<void>((resolve) => { answer = resolve; });
      return served(url, config);
    });
    fireEvent.change(input, { target: { value: '  Acme  ' } });
    await waitFor(() => expect(apiGet.mock.calls.some(([, config]) => config?.params?.q === 'Acme')).toBe(true));
    expect(screen.queryByRole('option', { name: createLabel('Acme') })).toBeNull();
    answer();
    expect(await screen.findByRole('option', { name: createLabel('Acme') })).toBeInTheDocument();
  });

  it('keeps the create option last when other suppliers only contain the text', async () => {
    renderField();
    await openAndType('supplier 14');
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(1));
    const options = screen.getAllByRole('option');
    expect(options[options.length - 1]).toHaveAccessibleName(createLabel('supplier 14'));
    expect(options[0]).not.toHaveAccessibleName(createLabel('supplier 14'));
  });

  it('hides the option when a supplier already has that name, whatever the case', async () => {
    renderField();
    await openAndType('SUPPLIER 0001');
    expect(await screen.findByRole('option', { name: 'Supplier 0001' })).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.queryByRole('option', { name: /createOption/ })).toBeNull();
  });

  it('asks an administrator when the person cannot create suppliers', async () => {
    auth.canCreateSupplier = false;
    renderField();
    await openAndType('Acme');
    expect(await screen.findByText('master-data:suppliers.noSupplierAskAdmin')).toBeInTheDocument();
    expect(screen.queryByRole('option')).toBeNull();
    expect(screen.queryByRole('option', { name: /createOption/ })).toBeNull();
  });

  it('offers to create a supplier in an empty workspace, its name typed in the dialog', async () => {
    apiGet.mockImplementation(async (_url: string, config?: { params?: Record<string, unknown> }) => (
      ({ data: { items: [], has_more: false } })
    ));
    apiPost.mockResolvedValue({ data: { id: 'sup-first', name: 'Acme', erp_supplier_id: null, status: 'enabled' } });
    const { onChange } = renderField();
    openList(screen.getByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'master-data:suppliers.newSupplierOption' }));
    const name = await screen.findByRole('textbox', { name: 'master-data:suppliers.fields.name' });
    expect(name).toHaveValue('');
    fireEvent.change(name, { target: { value: 'Acme' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('sup-first'));
  });

  it('creates the supplier, selects its id once, and leaves the record behind untouched', async () => {
    apiPost.mockResolvedValue({
      data: { id: 'sup-new', name: 'Acme', erp_supplier_id: 'F10009', status: 'enabled' },
    });
    const { onChange, invalidate } = renderField();
    await openAndType('Acme');
    fireEvent.click(await screen.findByRole('option', { name: createLabel('Acme') }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('master-data:suppliers.newSupplier');
    const name = screen.getByRole('textbox', { name: 'master-data:suppliers.fields.name' });
    expect(name).toHaveValue('Acme');
    fireEvent.change(name, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(await screen.findByText('master-data:suppliers.messages.nameRequired')).toBeInTheDocument();
    expect(apiPost).not.toHaveBeenCalled();

    fireEvent.change(name, { target: { value: 'Acme' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'master-data:suppliers.fields.erpSupplierId' }), {
      target: { value: ' F10009 ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));

    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(onChange).toHaveBeenCalledWith('sup-new');
    expect(apiPost).toHaveBeenCalledWith('/suppliers', {
      name: 'Acme',
      erp_supplier_id: 'F10009',
      notes: null,
      status: 'enabled',
      disabled_at: null,
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['lookup', '/suppliers/lookup'] });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('combobox')).toHaveValue('Acme');
    expect(screen.getByLabelText('contract name')).toHaveValue('My contract');
    expect(dialog).not.toBeInTheDocument();
  });

  it('offers the existing supplier when the name is already taken', async () => {
    let lookups = 0;
    apiGet.mockImplementation(async (url: string, config?: { params?: Record<string, unknown> }) => {
      calls.push({ url, params: config?.params ?? {} });
      const q = String(config?.params?.q ?? '');
      if (!q) return { data: { items: [], has_more: false } };
      lookups += 1;
      if (lookups === 1) return { data: { items: [], has_more: false } };
      return {
        data: {
          items: [{ id: 'sup-acme', name: 'ACME', erp_supplier_id: 'E-1', status: 'enabled' }],
          has_more: false,
        },
      };
    });
    apiPost.mockRejectedValue({
      response: { status: 409, data: { code: 'duplicate', message: 'Another supplier already has this name.' } },
    });
    const { onChange } = renderField();
    await openAndType('Acme');
    fireEvent.click(await screen.findByRole('option', { name: createLabel('Acme') }));
    fireEvent.click(await screen.findByRole('button', { name: 'common:buttons.create' }));

    expect(await screen.findByText('master-data:suppliers.messages.nameTaken')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'master-data:suppliers.selectExisting' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(onChange).toHaveBeenCalledWith('sup-acme');
    expect(apiPost).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('combobox')).toHaveValue('ACME');
    expect(screen.getByLabelText('contract name')).toHaveValue('My contract');
  });

  it('closes the dialog on Escape and on Cancel, and leaves the record open', async () => {
    const { onChange } = renderField();
    await openAndType('Acme');
    fireEvent.click(await screen.findByRole('option', { name: createLabel('Acme') }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(screen.getByRole('button', { name: 'buttons.cancel' }), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText('left the record')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText('contract name')).toHaveValue('My contract');

    const input = screen.getByRole('combobox');
    openList(input);
    fireEvent.change(input, { target: { value: 'Acme' } });
    fireEvent.click(await screen.findByRole('option', { name: createLabel('Acme') }));
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'buttons.cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText('left the record')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(dialog).not.toBeInTheDocument();
  });
});

describe('fetchLookupByIds', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockImplementation(async (_url: string, config?: { params?: Record<string, unknown> }) => ({
      data: { items: String(config?.params?.ids).split(',').map((id) => ({ id })), has_more: false },
    }));
  });

  it('reads more than 100 ids in batches of 100 (the server refuses more)', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => `id-${i}`);
    const rows = await fetchLookupByIds<{ id: string }>('/users/lookup', ids);
    expect(rows.map((row) => row.id)).toEqual(ids);
    expect(apiGet.mock.calls.map(([, config]) => String(config.params.ids).split(',').length)).toEqual([100, 100, 50]);
  });
});
