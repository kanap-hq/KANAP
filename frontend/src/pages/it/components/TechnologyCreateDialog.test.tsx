import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import TechnologyCreateDialog from './TechnologyCreateDialog';

const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
const features = vi.hoisted(() => ({ cveNames: false }));

const stableT = (key: string, options?: { reference?: string }) => (
  options?.reference ? `${key}:${options.reference}` : key
);
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: stableT, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
vi.mock('../../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features } }) }));
vi.mock('../../../api', () => ({ default: { get, post } }));
vi.mock('../../../hooks/useItOpsEnumOptions', () => ({
  default: () => ({
    settings: null,
    byField: {
      technologyFamily: [{ code: 'database', label: 'Database' }, { code: 'mainframe_os', label: 'Mainframe OS', deprecated: true }],
      hostingType: [
        { code: 'on_prem', label: 'On-prem', category: 'on_prem' },
        { code: 'legacy_dc', label: 'Old datacenter', category: 'on_prem', deprecated: true },
        { code: 'saas', label: 'SaaS', category: 'cloud' },
      ],
    },
    labelFor: (_field: string, code: string) => ({ database: 'Database', on_prem: 'On-prem', saas: 'SaaS' } as Record<string, string>)[code] ?? code ?? '',
  }),
}));

function renderDialog(onCreated = vi.fn(), onClose: () => void = () => undefined) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <TechnologyCreateDialog open onClose={onClose} onCreated={onCreated} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return onCreated;
}

describe('TechnologyCreateDialog', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    features.cveNames = false;
    get.mockImplementation(async (url: string) => {
      if (url === '/technologies/catalog') {
        return { data: { items: [{ key: 'mssqlserver', name: 'Microsoft SQL Server', editor: 'Microsoft', family: 'database', hosting_type: 'on_prem', versions: 9, latest_version: '2022', description: 'Microsoft relational database.' }] } };
      }
      if (url === '/technologies/editors') return { data: { items: ['Microsoft'] } };
      return { data: { items: [] } };
    });
  });

  it('puts the focus in the search field once the dialog is shown', async () => {
    renderDialog();
    await waitFor(() => expect(screen.getByLabelText('pages.technologies.create.searchLabel')).toHaveFocus());
  });

  it('adopts a catalog entry and opens the new technology', async () => {
    post.mockResolvedValueOnce({ data: { ok: true, created: true, technology: { id: 'u1', name: 'Microsoft SQL Server', reference: 'TEC-4' } } });
    const onCreated = renderDialog();
    fireEvent.change(screen.getByLabelText('pages.technologies.create.searchLabel'), { target: { value: 'sql' } });
    await waitFor(() => expect(get).toHaveBeenCalledWith('/technologies/catalog', { params: { q: 'sql', language: 'en' } }));
    const row = await screen.findByRole('listitem');
    // Name, then the family on that line; the editor under it. No description, no hosting type.
    const name = within(row).getByText('Microsoft SQL Server');
    const family = within(row).getByText('Database');
    const editor = within(row).getByText('Microsoft', { exact: true });
    expect(name.parentElement).toBe(family.parentElement);
    expect(editor.parentElement).toBe(row);
    expect(name.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(row).queryByText('On-prem')).toBeNull();
    expect(screen.getByText('Microsoft relational database.')).not.toBeVisible();
    expect(row).toHaveAccessibleDescription('Microsoft relational database.');
    expect(getComputedStyle(family).whiteSpace).toBe('nowrap');
    expect(getComputedStyle(name).whiteSpace).toBe('nowrap');
    fireEvent.mouseOver(row);
    expect(await screen.findByRole('tooltip', {}, { timeout: 2000 })).toHaveTextContent('Microsoft relational database.');
    fireEvent.click(name);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('TEC-4', 'technology'));
    expect(post).toHaveBeenCalledWith('/technologies/adopt', { catalog_key: 'mssqlserver', language: 'en' });
  });

  it('keeps a product without a description on the same two lines, with no tooltip', async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/technologies/catalog') {
        return { data: { items: [{ key: 'nginx', name: 'Nginx', editor: null, family: 'database', hosting_type: 'saas', versions: 1, latest_version: '1.24', description: '  ' }] } };
      }
      return { data: { items: [] } };
    });
    renderDialog();
    const row = await screen.findByRole('listitem');
    expect(within(row).getByText('Nginx')).toBeTruthy();
    expect(within(row).getByText('Database')).toBeTruthy();
    expect(within(row).queryByText('SaaS')).toBeNull();
    expect(row).not.toHaveAttribute('aria-describedby');
    // The editor line stays, empty, so the row does not collapse to one line.
    expect(row.querySelectorAll('.kanap-autocomplete-option-secondary').length).toBe(2);
    fireEvent.mouseOver(row);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 900)); });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('says when the entry completes a technology typed by hand, on the editor line', async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/technologies/catalog') {
        return {
          data: {
            items: [
              { key: 'postgresql', name: 'PostgreSQL', editor: 'PostgreSQL Global Development Group', family: 'database', hosting_type: 'on_prem', versions: 5, latest_version: '17', description: null, completes: 'TEC-50' },
              { key: 'redis', name: 'Redis', editor: null, family: 'database', hosting_type: 'on_prem', versions: 1, latest_version: '7.2', description: null, completes: 'TEC-10' },
              { key: 'nginx', name: 'Nginx', editor: 'F5', family: 'database', hosting_type: 'on_prem', versions: 1, latest_version: '1.24', description: null, completes: null },
            ],
          },
        };
      }
      return { data: { items: [] } };
    });
    renderDialog();
    const rows = await screen.findAllByRole('listitem');
    const pg = rows.find((row) => within(row).queryByText('PostgreSQL'))!;
    const mention = within(pg).getByText('pages.technologies.create.completes:TEC-50');
    const editor = within(pg).getByText('PostgreSQL Global Development Group');
    // The mention sits with the editor, in the secondary line. The row stays two lines.
    expect(mention.parentElement).toBe(editor.parentElement);
    expect(mention.parentElement).toHaveClass('kanap-autocomplete-option-secondary');
    expect(getComputedStyle(mention).whiteSpace).toBe('nowrap');
    expect(pg.childElementCount).toBe(2);
    expect(pg.children[1]).toBe(mention.parentElement);
    const redis = rows.find((row) => within(row).queryByText('Redis'))!;
    expect(within(redis).getByText('pages.technologies.create.completes:TEC-10')).toBeTruthy();
    expect(redis.childElementCount).toBe(2);
    expect(redis.querySelectorAll('.kanap-autocomplete-option-secondary').length).toBe(2);
    const nginx = rows.find((row) => within(row).queryByText('Nginx'))!;
    expect(within(nginx).queryByText(/completes/)).toBeNull();
  });

  it('creates a technology missing from the catalog', async () => {
    post.mockResolvedValueOnce({ data: { id: 'u2', reference: 'TEC-5', name: 'In-house broker' } });
    const onCreated = renderDialog();
    fireEvent.click(screen.getByText('pages.technologies.create.manualLink'));
    fireEvent.change(screen.getByLabelText('workspace.technology.fields.name'), { target: { value: 'In-house broker' } });
    // On premises by default; the retired type is not offered.
    expect(screen.getByLabelText('workspace.technology.fields.hostingType').textContent).toBe('On-prem');
    fireEvent.mouseDown(screen.getByLabelText('workspace.technology.fields.hostingType'));
    expect(screen.queryByRole('option', { name: 'Old datacenter' })).toBeNull();
    fireEvent.click(await screen.findByRole('option', { name: 'SaaS' }));
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('TEC-5', 'technology'));
    expect(post).toHaveBeenCalledWith('/technologies', { name: 'In-house broker', family: undefined, editor: undefined, hosting_type: 'saas' });
  });

  it('does not offer a retired family to a new technology (rule P7)', async () => {
    renderDialog();
    fireEvent.click(screen.getByText('pages.technologies.create.manualLink'));
    fireEvent.mouseDown(screen.getByLabelText('workspace.technology.fields.family'));
    expect(await screen.findByRole('option', { name: 'Database' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Mainframe OS' })).toBeNull();
  });

  it('says that an entry is a utility, and opens the utility it creates', async () => {
    get.mockImplementation(async (url: string) => {
      if (url !== '/technologies/catalog') return { data: { items: [] } };
      return {
        data: {
          items: [{ key: '7-zip', kind: 'utility', name: '7-Zip', editor: 'Igor Pavlov', family: 'database', hosting_type: 'on_premise', versions: 0, latest_version: null, description: null, completes: null }],
          adopted: [{ key: 'winrar', kind: 'utility', name: 'WinRAR', editor: 'win.rar', family: 'database', family_label: 'Database', reference: 'UTI-8', id: 'rar' }],
        },
      };
    });
    post.mockResolvedValue({ data: { technology: { reference: 'UTI-7', kind: 'utility' } } });
    const onCreated = renderDialog();
    await screen.findByText('7-Zip');
    fireEvent.change(screen.getByLabelText('pages.technologies.create.searchLabel'), { target: { value: 'r' } });
    await screen.findByText('WinRAR');
    const [offered, held] = screen.getAllByRole('listitem');
    for (const row of [offered, held]) {
      expect(within(row).getByText('pages.vulnerabilities.kinds.utility')).toBeTruthy();
      expect(within(row).queryByText('Database')).toBeNull();
    }
    fireEvent.click(held);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('UTI-8', 'utility'));
    fireEvent.click(offered);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('UTI-7', 'utility'));
  });

  it('lists an already adopted entry with its reference, and opens it instead of adopting it', async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/technologies/catalog') {
        return {
          data: {
            items: [{
              key: 'amazon-aurora-postgresql',
              name: 'Amazon Aurora PostgreSQL',
              editor: 'AWS',
              family: 'database',
              hosting_type: 'public_cloud',
              versions: 1,
              latest_version: '16',
              description: null,
              completes: null,
            }],
            adopted: [{
              key: 'postgresql',
              name: 'PostgreSQL',
              editor: 'PostgreSQL Global Development Group',
              family: 'database',
              family_label: 'Database',
              reference: 'TEC-3',
              id: 'pg-id',
            }],
          },
        };
      }
      return { data: { items: [] } };
    });
    const onCreated = renderDialog();
    const offer = await screen.findByRole('listitem');
    expect(within(offer).getByText('Amazon Aurora PostgreSQL')).toBeTruthy();
    expect(screen.queryByText('pages.technologies.create.alreadyHeading')).toBeNull();
    expect(screen.queryByText('TEC-3')).toBeNull();

    fireEvent.change(screen.getByLabelText('pages.technologies.create.searchLabel'), { target: { value: 'postgres' } });
    await waitFor(() => expect(get).toHaveBeenCalledWith('/technologies/catalog', { params: { q: 'postgres', language: 'en' } }));
    const heading = await screen.findByText('pages.technologies.create.alreadyHeading');
    const rows = screen.getAllByRole('listitem');
    const aurora = rows.find((row) => within(row).queryByText('Amazon Aurora PostgreSQL'))!;
    const pg = rows.find((row) => within(row).queryByText('PostgreSQL', { exact: true }))!;
    expect(aurora.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(heading.compareDocumentPosition(pg) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const reference = within(pg).getByText('TEC-3');
    expect(reference.parentElement).toHaveClass('kanap-autocomplete-option-secondary');
    expect(getComputedStyle(reference).whiteSpace).toBe('nowrap');
    expect(within(pg).getByText('Database')).toBeTruthy();
    expect(within(pg).getByText('PostgreSQL Global Development Group')).toBeTruthy();
    expect(pg.childElementCount).toBe(2);
    fireEvent.click(pg);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('TEC-3', 'technology'));
    expect(post).not.toHaveBeenCalled();
  });

  it('replaces the empty catalog message with the adopted section, and keeps the manual link', async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/technologies/catalog') {
        return {
          data: {
            items: [],
            adopted: [{
              key: 'postgresql',
              name: 'PostgreSQL',
              editor: 'PostgreSQL Global Development Group',
              family: 'database',
              family_label: 'Database',
              reference: 'TEC-3',
              id: 'pg-id',
            }],
          },
        };
      }
      return { data: { items: [] } };
    });
    renderDialog();
    expect(await screen.findByText('pages.technologies.create.noMatch')).toBeTruthy();
    expect(screen.queryByText('pages.technologies.create.alreadyHeading')).toBeNull();
    expect(screen.getByText('pages.technologies.create.manualLink')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('pages.technologies.create.searchLabel'), { target: { value: 'postgres' } });
    expect(await screen.findByText('pages.technologies.create.alreadyHeading')).toBeTruthy();
    expect(screen.queryByText('pages.technologies.create.noMatch')).toBeNull();
    expect(screen.getByText('TEC-3')).toBeTruthy();
    expect(screen.getByText('pages.technologies.create.manualLink')).toBeTruthy();
  });

  const cveOffers = [
    { vendor: 'Acme', product: 'Edge Gate', name: 'Edge Gate', editor: 'Acme', cve_count: 12, technology: null },
    { vendor: 'n/a', product: 'edge-lib', name: 'edge-lib', editor: null, cve_count: 3, technology: null },
    { vendor: 'Acme', product: 'Edge Manager', name: 'Edge Manager', editor: 'Acme', cve_count: 2, technology: { id: 'm', reference: 'TEC-7', name: 'Our manager' } },
  ];
  const offerCveNames = () => {
    features.cveNames = true;
    get.mockImplementation(async (url: string) => (
      { data: url === '/technologies/cve-names' ? { items: cveOffers } : { items: [], adopted: [] } }
    ));
  };
  const searchFor = (value: string) => fireEvent.change(screen.getByLabelText('pages.technologies.create.searchLabel'), { target: { value } });

  it('creates a technology from a name published on CVE.org in one click, followed by that name', async () => {
    offerCveNames();
    post.mockResolvedValueOnce({ data: { created: true, technology: { id: 'n', kind: 'technology', reference: 'TEC-9', name: 'Edge Gate' } } });
    const onCreated = renderDialog();
    expect(screen.queryByText('pages.technologies.create.cveHeading')).toBeNull();
    searchFor('edge');
    const list = await screen.findByRole('list', { name: 'pages.technologies.create.cveHeading' });
    expect(get).toHaveBeenCalledWith('/technologies/cve-names', { params: { q: 'edge' } });
    const row = within(list).getByText('Edge Gate').closest('button')!;
    expect(within(row).getByText('workspace.technology.cveNames.optionCount')).toBeTruthy();
    expect(within(row).getByText('Acme')).toBeTruthy();
    expect(screen.queryByText('n/a')).toBeNull();
    fireEvent.click(row);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('TEC-9', 'technology'));
    expect(post).toHaveBeenCalledWith('/technologies/from-product', { target: { kind: 'cve_name', vendor: 'Acme', product: 'Edge Gate' } });
  });

  it('names the technology as its line says, and follows the published name', async () => {
    features.cveNames = true;
    get.mockImplementation(async (url: string) => (
      { data: url === '/technologies/cve-names'
        ? { items: [{ vendor: 'TeamViewer', product: 'Remote', name: 'TeamViewer Remote', editor: 'TeamViewer', cve_count: 1530, technology: null }] }
        : { items: [], adopted: [] } }
    ));
    post.mockResolvedValueOnce({ data: { created: true, technology: { reference: 'TEC-9' } } });
    renderDialog();
    fireEvent.change(screen.getByLabelText('pages.technologies.create.searchLabel'), { target: { value: 'remote' } });
    const name = await screen.findByText('TeamViewer Remote');
    const row = name.closest('button')!;
    // The count keeps its width: the name is the part that shortens, with its tooltip.
    expect(getComputedStyle(within(row).getByText('workspace.technology.cveNames.optionCount')).flex).toBe('0 0 auto');
    Object.defineProperty(name, 'scrollWidth', { configurable: true, value: 500 });
    Object.defineProperty(name, 'clientWidth', { configurable: true, value: 200 });
    fireEvent.mouseEnter(row);
    fireEvent.mouseOver(row);
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(await screen.findByRole('tooltip', {}, { timeout: 2000 })).toHaveTextContent('TeamViewer Remote');
    fireEvent.click(row);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/technologies/from-product', {
      target: { kind: 'cve_name', vendor: 'TeamViewer', product: 'Remote' },
    }));
  });

  it('stays open on Enter in the search field', () => {
    const onClose = vi.fn();
    renderDialog(vi.fn(), onClose);
    fireEvent.keyDown(screen.getByLabelText('pages.technologies.create.searchLabel'), { key: 'Enter' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('opens the technology that already carries the CVE.org name', async () => {
    offerCveNames();
    const onCreated = renderDialog();
    searchFor('edge');
    fireEvent.click(await screen.findByText('TEC-7'));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('TEC-7', 'technology'));
    expect(post).not.toHaveBeenCalled();
  });

  it('asks for no CVE.org name when the instance does not receive the list, nor under two characters', async () => {
    const asked = () => get.mock.calls.filter(([url]) => url === '/technologies/cve-names').length;
    renderDialog();
    searchFor('edge');
    await waitFor(() => expect(get).toHaveBeenCalledWith('/technologies/catalog', { params: { q: 'edge', language: 'en' } }));
    expect(asked()).toBe(0);
    expect(screen.queryByText('pages.technologies.create.cveHeading')).toBeNull();
    features.cveNames = true;
    searchFor('e');
    await waitFor(() => expect(get).toHaveBeenCalledWith('/technologies/catalog', { params: { q: 'e', language: 'en' } }));
    expect(asked()).toBe(0);
  });

  it('says that the CVE.org names could not be searched', async () => {
    features.cveNames = true;
    get.mockImplementation(async (url: string) => {
      if (url === '/technologies/cve-names') throw new Error('down');
      return { data: { items: [], adopted: [] } };
    });
    renderDialog();
    searchFor('edge');
    expect(await screen.findByText('workspace.technology.cveNames.searchFailed')).toBeTruthy();
  });

  it('says under the name that the tenant already has it, and goes back to the catalog', async () => {
    post.mockRejectedValueOnce({ response: { status: 409, data: { code: 'duplicate', message: 'A technology with this name already exists.' } } });
    const onCreated = renderDialog();
    fireEvent.click(screen.getByText('pages.technologies.create.manualLink'));
    fireEvent.change(screen.getByLabelText('workspace.technology.fields.name'), { target: { value: 'Microsoft SQL Server' } });
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.create' }));
    expect(await screen.findByText('workspace.technology.messages.duplicateName')).toBeTruthy();
    expect(onCreated).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('pages.technologies.create.backToCatalog'));
    expect(screen.getByLabelText('pages.technologies.create.searchLabel')).toBeTruthy();
  });
});
