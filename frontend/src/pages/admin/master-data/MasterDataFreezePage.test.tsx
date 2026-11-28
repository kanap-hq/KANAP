import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { formatShortDate } from '../../../lib/dateFormat';
import { createAppTheme } from '../../../config/ThemeContext';

const ACTOR = 'ad63ce51-d2a4-44d8-8f57-4129cb2eeb5a';
const state = vi.hoisted(() => ({
  companies: {
    frozen: true,
    frozenAt: '2026-10-19T10:00:00.000Z',
    frozenBy: 'ad63ce51-d2a4-44d8-8f57-4129cb2eeb5a',
    frozenByName: 'Claude Test' as string | null,
  },
}));

vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));
vi.mock('../../../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../../hooks/useFreezeState', () => ({
  useFreezeState: () => ({
    data: {
      summary: {
        scopes: {
          companies: state.companies,
          departments: { frozen: false, frozenAt: null, frozenBy: null, frozenByName: null },
        },
      },
    },
    isLoading: false,
    isFetching: false,
    error: null,
  }),
}));

import api from '../../../api';
import { KanapDialogProvider } from '../../../components/design';
import MasterDataFreezePage from './MasterDataFreezePage';

const post = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
const YEAR = new Date().getFullYear();

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <ThemeProvider theme={createAppTheme('light')}>
          <MemoryRouter>
            <KanapDialogProvider>
              <MasterDataFreezePage />
            </KanapDialogProvider>
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

describe('MasterDataFreezePage', () => {
  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({ data: { year: YEAR, entries: [], summary: { year: YEAR, scopes: {} } } });
  });

  afterEach(async () => {
    state.companies.frozenByName = 'Claude Test';
    state.companies.frozen = true;
    await i18n.changeLanguage('en');
  });

  it('names the person who froze the metrics, with the date, and never the user id', async () => {
    await i18n.changeLanguage('fr');
    renderPage();
    const date = formatShortDate('2026-10-19T10:00:00.000Z', 'fr', { year: 'always' });
    expect(screen.getByText(`Gelé par Claude Test le ${date}`)).toBeInTheDocument();
    expect(screen.queryByText(ACTOR)).toBeNull();
    expect(i18n.t('master-data:admin.freeze.frozenBy', { name: 'Claude Test', date: '19 Oct 2026', lng: 'en' })).toBe('Frozen by Claude Test on 19 Oct 2026');
    expect(i18n.t('master-data:admin.freeze.frozenBy', { name: 'Claude Test', date: '19. Okt. 2026', lng: 'de' })).toBe('Eingefroren von Claude Test am 19. Okt. 2026');
    expect(i18n.t('master-data:admin.freeze.frozenBy', { name: 'Claude Test', date: '19 oct 2026', lng: 'es' })).toBe('Congelado por Claude Test el 19 oct 2026');
  });

  it('stays on Frozen when the person has no name', async () => {
    await i18n.changeLanguage('fr');
    state.companies.frozenByName = null;
    renderPage();
    expect(screen.getByText('Gelé')).toBeInTheDocument();
    expect(screen.queryByText(ACTOR)).toBeNull();
  });

  it('asks before freezing, naming the year and the scopes, and says what the freeze blocks', async () => {
    state.companies.frozen = false;
    renderPage();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Companies' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Departments' }));
    fireEvent.click(screen.getByRole('button', { name: 'Freeze data' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(`Freeze the company and department metrics of ${YEAR}?`)).toBeInTheDocument();
    expect(within(dialog).getByText('Their metrics of this year can no longer be entered or changed until they are unfrozen.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Freeze data' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/freeze-states/freeze', { year: YEAR, scopes: [{ scope: 'companies' }, { scope: 'departments' }] }));
    expect(await screen.findByText('Data frozen successfully.')).toBeInTheDocument();
  });

  it('sends nothing when the freeze is cancelled', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Departments' }));
    fireEvent.click(screen.getByRole('button', { name: 'Freeze data' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(`Freeze the department metrics of ${YEAR}?`)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(post).not.toHaveBeenCalled();
  });

  it('unfreezes at once, without a question', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Companies' }));
    fireEvent.click(screen.getByRole('button', { name: 'Unfreeze data' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/freeze-states/unfreeze', { year: YEAR, scopes: [{ scope: 'companies' }] }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('freezes only the open scopes, and names only them in the question', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Companies' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Departments' }));
    fireEvent.click(screen.getByRole('button', { name: 'Freeze data' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(`Freeze the department metrics of ${YEAR}?`)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Freeze data' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/freeze-states/freeze', { year: YEAR, scopes: [{ scope: 'departments' }] }));
  });

  it('keeps Freeze off when every checked scope is frozen, and Unfreeze off when every one is open', () => {
    renderPage();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Companies' }));
    expect(screen.getByRole('button', { name: 'Freeze data' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Unfreeze data' })).toBeEnabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Companies' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Departments' }));
    expect(screen.getByRole('button', { name: 'Unfreeze data' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Freeze data' })).toBeEnabled();
  });

  it('unfreezes only the frozen scopes', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Companies' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Departments' }));
    fireEvent.click(screen.getByRole('button', { name: 'Unfreeze data' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/freeze-states/unfreeze', { year: YEAR, scopes: [{ scope: 'companies' }] }));
  });

  it('says a refused freeze beside the pill, without an unhandled rejection', async () => {
    post.mockRejectedValue({ response: { status: 500, data: {} } });
    renderPage();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Companies' }));
    fireEvent.click(screen.getByRole('button', { name: 'Unfreeze data' }));
    expect(await screen.findByText('Unable to unfreeze data.')).toBeInTheDocument();
  });
});
