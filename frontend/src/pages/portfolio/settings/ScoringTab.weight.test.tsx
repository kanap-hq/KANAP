import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import { KanapDialogProvider } from '../../../components/design';
import i18n from '../../../i18n';
import SettingsPage from '../SettingsPage';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn(), patch: vi.fn() }));
vi.mock('../../../api', () => ({ default: api }));
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ hasLevel: () => true }) }));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={['/portfolio/settings/criteria']}>
            <Routes>
              <Route path="/portfolio/settings/:tab" element={<SettingsPage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

/** A criterion as the API sends it: `weight` is a numeric column, so it arrives as a string. */
const storedCriterion = (weight: string) => ({
  id: 'criterion-1',
  name: 'Impact',
  enabled: true,
  inverted: false,
  weight,
  display_order: 0,
  values: [
    { id: 'value-1', label: 'Bas', position: 0, triggers_mandatory_bypass: false },
    { id: 'value-2', label: 'Haut', position: 1, triggers_mandatory_bypass: false },
  ],
});

function serveCriteria(weight: string) {
  const fallback = api.get.getMockImplementation()!;
  api.get.mockImplementation(async (url: string) => (
    url === '/portfolio/criteria' ? { data: [storedCriterion(weight)] } : fallback(url)
  ));
}

describe('portfolio criterion weight', () => {
  beforeEach(async () => {
    for (const fn of Object.values(api)) fn.mockReset();
    api.get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/skills') return { data: { items: [], grouped: {} } };
      if (url === '/portfolio/classification/all') return { data: { sources: [], categories: [], taskTypes: [] } };
      if (url === '/portfolio/settings') return { data: { mandatory_bypass_enabled: false } };
      return { data: [] };
    });
    api.post.mockResolvedValue({ data: { id: 'criterion-1' } });
    api.patch.mockResolvedValue({ data: {} });
    await i18n.changeLanguage('fr');
  });

  it('opens a stored criterion, renamed only, with its weight sent unchanged as a number', async () => {
    serveCriteria('10.00');
    renderPage();
    const edit = (await screen.findByTestId('EditIcon')).closest('button')!;
    fireEvent.click(edit);
    const dialog = await screen.findByRole('dialog', { name: 'Modifier le critère' });

    const weight = within(dialog).getByRole('textbox', { name: 'Pondération' });
    expect(weight).toHaveValue('10');
    expect(weight).not.toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Impact métier' } });
    const save = within(dialog).getByRole('button', { name: 'Enregistrer' });
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/portfolio/criteria/criterion-1', expect.objectContaining({
      name: 'Impact métier',
      weight: 10,
    })));
  });

  it('shows the stored weight on the card with the decimal mark of the language', async () => {
    serveCriteria('1.50');
    renderPage();
    expect((await screen.findByText(/^Pondération/)).textContent).toBe('Pondération\u00a0: 1,5');
  });

  it('sends 1.5 when French types 1,5 as the criterion weight', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Ajouter un critère' }));
    const dialog = await screen.findByRole('dialog', { name: 'Créer un critère' });

    expect(await within(dialog).findByDisplayValue('Bas')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Nom' }), { target: { value: 'Impact' } });
    const weight = within(dialog).getByRole('textbox', { name: 'Pondération' });
    fireEvent.change(weight, { target: { value: '1,5' } });

    expect(weight).toHaveValue('1,5');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/portfolio/criteria', expect.objectContaining({
      name: 'Impact',
      weight: 1.5,
    })));
  });
});
