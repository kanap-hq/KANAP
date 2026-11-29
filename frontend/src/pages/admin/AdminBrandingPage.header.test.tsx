import React from 'react';
import '../../i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminBrandingPage from './AdminBrandingPage';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import { KanapDialogProvider } from '../../components/design';
import { TenantProvider, useTenant } from '../../tenant/TenantContext';

vi.mock('../../api', () => ({
  default: { get: vi.fn(), patch: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: () => true }),
}));

// The workspace as the server stores it: the settings and the public workspace details read it.
let stored: Record<string, unknown>;

/** The name the application's header shows, read where the header reads it. */
function HeaderName() {
  const { organisationName } = useTenant();
  return <span data-testid="header-name">{organisationName}</span>;
}

beforeEach(() => {
  vi.clearAllMocks();
  stored = {
    name: 'Acme', has_logo: false, has_dark_logo: false, logo_version: 0,
    use_logo_in_dark: true, primary_color_light: null, primary_color_dark: null,
  };
  (api.get as any).mockImplementation((url: string) => {
    if (url === '/admin/branding/settings') return Promise.resolve({ data: { ...stored } });
    if (url === '/public/tenant-info') {
      return Promise.resolve({ data: { slug: 'acme', name: stored.name, displayName: stored.name, useLogoInDark: true } });
    }
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
  (api.patch as any).mockImplementation((_url: string, body: Record<string, unknown>) => {
    stored = { ...stored, ...body };
    return Promise.resolve({ data: { ok: true, ...stored } });
  });
});

describe('AdminBrandingPage and the application header', () => {
  it('shows the saved name in the header and the tab title without reloading', async () => {
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <MemoryRouter>
          <KanapDialogProvider>
            <TenantProvider>
              <HeaderName />
              <AdminBrandingPage />
            </TenantProvider>
          </KanapDialogProvider>
        </MemoryRouter>
      </ThemeProvider>,
    );
    const field = await screen.findByRole('textbox', { name: 'Workspace name' });
    expect(screen.getByTestId('header-name')).toHaveTextContent('Acme');
    // Typed, then the pause: the save goes without leaving the field.
    fireEvent.change(field, { target: { value: 'Globex' } });
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/branding/settings', { name: 'Globex' }), { timeout: 2000 });
    await waitFor(() => expect(screen.getByTestId('header-name')).toHaveTextContent('Globex'));
    expect(document.title).toBe('Globex');
    expect(api.get).toHaveBeenCalledTimes(3);
  });
});
