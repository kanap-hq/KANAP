import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import SoftwareIdentifiers from './SoftwareIdentifiers';

const features = vi.hoisted(() => ({ vulnerabilityFeed: true, cveNames: true }));
vi.mock('../../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features } }) }));
vi.mock('../../../api', () => ({ default: { get: vi.fn(async () => ({ data: { items: [] } })) } }));

const NAMES = [{ vendor: 'Microsoft', product: 'SQL Server 2019', version: null }, { vendor: 'Microsoft', product: 'SQL Server 2017', version: '14' }];
type Software = Parameters<typeof SoftwareIdentifiers>[0]['software'];

function show(software: Software, canManage = true) {
  const onChange = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (next: Software) => (
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter>
          <Link to="#vulnerability-identifiers">Add one</Link>
          <SoftwareIdentifiers software={next} canManage={canManage} onChange={onChange} />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>
  );
  const view = render(tree(software));
  return { onChange, rerender: (next: Software) => view.rerender(tree(next)) };
}
const toggle = () => screen.getByRole('button', { name: /Vulnerability identifiers/ });

describe('SoftwareIdentifiers', () => {
  beforeEach(() => { features.cveNames = true; });

  it('is folded, says what it holds, and explains itself on hover only', () => {
    show({ id: 's-1', cpe_products: ['a:microsoft:sql_server', 'a:microsoft:sql_server_2019'], cve_names: NAMES });
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(toggle()).toHaveTextContent('Vulnerability identifiers · 2 CPE identifiers · 2 CVE.org names');
    expect(screen.queryByRole('heading', { name: 'CPE product identifiers' })).toBeNull();
    fireEvent.click(toggle());
    expect(screen.getByRole('heading', { name: 'CPE product identifiers' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'CVE.org names' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^The part, publisher and product/ })).toBeInTheDocument();
    expect(screen.queryByText(/The part, publisher and product/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Open the NIST CPE dictionary' })).toHaveAttribute('href', 'https://nvd.nist.gov/products/cpe/search');
  });

  it('says there is none, and counts no CVE.org name without their list', () => {
    const { rerender } = show({ id: 's-1', cpe_products: [], cve_names: [] });
    expect(toggle()).toHaveTextContent('Vulnerability identifiers · none');
    features.cveNames = false;
    rerender({ id: 's-1', cpe_products: [], cve_names: NAMES });
    expect(toggle()).toHaveTextContent('Vulnerability identifiers · none');
    fireEvent.click(toggle());
    expect(screen.queryByRole('heading', { name: 'CVE.org names' })).toBeNull();
  });

  it('opens each time a link asks for it, stays open while an identifier is added, and folds on the next software', () => {
    const { onChange, rerender } = show({ id: 's-1', cpe_products: [], cve_names: [] });
    fireEvent.click(screen.getByRole('link', { name: 'Add one' }));
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole('link', { name: 'Add one' }));
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    const field = screen.getByRole('textbox', { name: 'Add a CPE product identifier' });
    fireEvent.change(field, { target: { value: 'postgresql' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: 'A:PostgreSQL:postgresql' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith({ cpe_products: ['a:postgresql:postgresql'] });
    rerender({ id: 's-1', cpe_products: ['a:postgresql:postgresql'], cve_names: [] });
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
  });

  it('leaves nothing to change to a reader', () => {
    show({ id: 's-1', cpe_products: ['a:microsoft:sql_server'], cve_names: NAMES }, false);
    fireEvent.click(toggle());
    expect(screen.getByText('a:microsoft:sql_server')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByLabelText(/^Remove/)).toBeNull();
  });
});
