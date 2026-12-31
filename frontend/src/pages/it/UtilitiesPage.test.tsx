import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import UtilitiesPage from './UtilitiesPage';

const auth = vi.hoisted(() => ({ level: 'admin' }));
const features = vi.hoisted(() => ({ vulnerabilityFeed: true }));
const seen = vi.hoisted(() => ({ grid: null as any, remove: null as any, type: null as any }));
const post = vi.hoisted(() => vi.fn());
const stableT = (key: string, options?: Record<string, unknown>) => (options?.count === undefined ? key : `${key}:${options.count}`);
vi.mock('react-i18next', () => ({ initReactI18next: { type: '3rdParty', init: () => undefined }, useTranslation: () => ({ t: stableT, i18n: { language: 'en', resolvedLanguage: 'en' } }) }));
const RANK: Record<string, number> = { none: 0, reader: 1, member: 2, admin: 3 };
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (resource: string, level: string) => resource === 'infrastructure' && RANK[auth.level] >= RANK[level] }),
}));
vi.mock('../../config/FeaturesContext', () => ({ useFeatures: () => ({ config: { features } }) }));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post } }));
vi.mock('../../i18n/useLocale', () => ({ useLocale: () => 'en' }));
vi.mock('../../components/PageHeader', () => ({ default: (props: any) => <header>{props.actions}</header> }));
vi.mock('../../components/DeleteSelectedButton', () => ({ default: (props: any) => { seen.remove = props; return <button>delete selected</button>; } }));
vi.mock('../../components/software/ChangeTypeButton', () => ({ default: (props: any) => { seen.type = props; return null; } }));
vi.mock('../../components/ServerDataGrid', () => ({ default: (props: any) => { seen.grid = props; return null; } }));
vi.mock('../ForbiddenPage', () => ({ default: () => <div>forbidden</div> }));

const show = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <ThemeProvider theme={createAppTheme('light')}><MemoryRouter><UtilitiesPage /></MemoryRouter></ThemeProvider>
  </QueryClientProvider>,
);
const cell = (field: string, data: unknown) => {
  const { cellRenderer: Cell } = seen.grid.columns.find((column: any) => column.field === field);
  return render(<ThemeProvider theme={createAppTheme('light')}><MemoryRouter><Cell data={data} /></MemoryRouter></ThemeProvider>).container;
};

describe('UtilitiesPage', () => {
  beforeEach(() => {
    auth.level = 'admin';
    features.vulnerabilityFeed = true;
    post.mockReset();
  });

  it('lists the utilities with the columns of the contract', () => {
    show();
    expect(seen.grid.endpoint).toBe('/utilities');
    expect(seen.grid.columns.map((column: any) => column.field)).toEqual(['reference', 'name', 'editor', 'versions', 'servers', 'vulnerabilities_to_review']);
  });

  it('shows the label of one version and the number of several', () => {
    show();
    expect(cell('versions', { versions: [] })).toHaveTextContent('—');
    expect(cell('versions', { versions: [{ id: 'v1', label: '24.08', servers: 3 }] })).toHaveTextContent('24.08');
    expect(cell('versions', { versions: [{ id: 'v1', label: '130', servers: 1 }, { id: 'v2', label: '131', servers: 4 }] })).toHaveTextContent('utilities.versionCount:2');
  });

  it('opens every vulnerability of a utility out of the alerts, which the page hides by default', () => {
    show();
    const row = { id: 'u1', reference: 'UTI-29', vulnerabilities_to_review: 4, vulnerabilities_severe: 1 };
    expect(cell('vulnerabilities_to_review', { ...row, vulnerability_alerts: false }).querySelector('a')).toHaveAttribute('href', '/it/vulnerabilities?technology=UTI-29&alerts=all');
    expect(cell('vulnerabilities_to_review', { ...row, vulnerability_alerts: true }).querySelector('a')).toHaveAttribute('href', '/it/vulnerabilities?technology=UTI-29');
  });

  it('offers each action to the right that carries it', () => {
    auth.level = 'reader';
    const { unmount } = show();
    expect(screen.queryByText('utilities.new')).not.toBeInTheDocument();
    expect(screen.queryByText('delete selected')).not.toBeInTheDocument();
    expect(screen.getByText('common:export.button')).toBeInTheDocument();
    unmount();
    auth.level = 'member';
    const member = show();
    expect(screen.getByText('utilities.new')).toBeInTheDocument();
    expect(screen.queryByText('delete selected')).not.toBeInTheDocument();
    member.unmount();
    auth.level = 'none';
    show();
    expect(screen.getByText('forbidden')).toBeInTheDocument();
  });

  it('changes the type of the ticked utilities, which a member may tick', () => {
    auth.level = 'member';
    show();
    expect(seen.grid.enableRowSelection).toBe(true);
    act(() => seen.grid.onSelectionChanged([{ id: 'u1', reference: 'UTI-1', name: '7-Zip', servers: 3 }]));
    expect(seen.type).toMatchObject({ list: true, items: [{ kind: 'utility', id: 'u1', reference: 'UTI-1', name: '7-Zip' }] });
  });

  it('deletes through the utilities and counts only what is not refused', async () => {
    post.mockResolvedValue({ data: { refused: [{ id: 'u2', code: 'RECORD_IN_USE' }], removes: [] } });
    show();
    expect(seen.remove.endpoint).toBe('/utilities/bulk');
    await expect(seen.remove.checkDelete(['u1', 'u2', 'u3'])).resolves.toMatchObject({ warning: 'utilities.delete.warning:2' });
    expect(post).toHaveBeenCalledWith('/utilities/delete-check', { ids: ['u1', 'u2', 'u3'] });
  });
});
