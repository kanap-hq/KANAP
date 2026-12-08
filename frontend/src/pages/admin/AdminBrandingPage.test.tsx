import React from 'react';
import i18n from '../../i18n';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminBrandingPage from './AdminBrandingPage';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import { KanapDialogProvider } from '../../components/design';

const { refreshTenantInfo } = vi.hoisted(() => ({
  refreshTenantInfo: vi.fn(),
}));

vi.mock('../../api', () => ({
  default: {
    get: vi.fn(),
    patch: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

// The reader's rights: every level by default (an Administrator), or the levels listed.
const auth = vi.hoisted(() => ({ rights: null as null | Record<string, string> }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level: string) => {
      if (!auth.rights) return true;
      const rank: Record<string, number> = { reader: 1, contributor: 2, member: 3, admin: 4 };
      return (rank[auth.rights[resource]] ?? 0) >= (rank[level] ?? 0);
    },
  }),
}));

// The logos the workspace serves: its own light logo by default.
const tenantLogos = vi.hoisted(() => ({ logoUrl: '/api/public/branding/logo?v=1' as string | null }));
vi.mock('../../tenant/TenantContext', () => ({
  useTenant: () => ({
    isPlatformHost: false,
    logoUrl: tenantLogos.logoUrl,
    darkLogoUrl: null,
    organisationName: 'Acme',
    refreshTenantInfo,
  }),
}));

type Stored = {
  name: string;
  has_logo: boolean;
  has_dark_logo: boolean;
  logo_version: number;
  use_logo_in_dark: boolean;
  use_workspace_name: boolean;
  primary_color_light: string | null;
  primary_color_dark: string | null;
};

// The API's answers, in its shape: a version number, colours in capitals or null.
let stored: Stored;
const DEFAULTS: Stored = {
  name: 'Acme',
  has_logo: false,
  has_dark_logo: false,
  logo_version: 0,
  use_logo_in_dark: true,
  use_workspace_name: false,
  primary_color_light: null,
  primary_color_dark: null,
};

function settingsAnswer() {
  return { data: { ...stored } };
}

function refusal(message: string, code?: string) {
  return Object.assign(new Error(message), { response: { status: 400, data: { statusCode: 400, message, ...(code ? { code } : {}) } } });
}

function renderPage() {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MemoryRouter>
        <KanapDialogProvider>
          <AdminBrandingPage />
        </KanapDialogProvider>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

/** Every button but the History button of the header, which a reader has too. */
function buttonsButHistory() {
  const buttons = screen.queryAllByRole('button');
  const history = buttons.filter((button) => /^(History|.*auditLogs\.history\.title)$/.test(button.getAttribute('aria-label') ?? ''));
  expect(history).toHaveLength(1);
  return buttons.filter((button) => !history.includes(button));
}
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  auth.rights = null;
  stored = { ...DEFAULTS };
  refreshTenantInfo.mockResolvedValue(undefined);
  (api.get as any).mockImplementation((url: string) => {
    if (url === '/admin/branding/settings') return Promise.resolve(settingsAnswer());
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
  (api.patch as any).mockImplementation((_url: string, body: Record<string, unknown>) => {
    const next = { ...body };
    for (const key of ['primary_color_light', 'primary_color_dark']) {
      if (typeof next[key] === 'string') next[key] = (next[key] as string).toUpperCase();
    }
    stored = { ...stored, ...next } as Stored;
    return Promise.resolve({ data: { ok: true, ...stored } });
  });
  (api.post as any).mockImplementation((url: string, _body: unknown, config?: { params?: { variant?: string } }) => {
    if (url === '/admin/branding/reset') {
      stored = { ...DEFAULTS, name: stored.name, logo_version: stored.logo_version + 1 };
    } else {
      stored = { ...stored, [config?.params?.variant === 'dark' ? 'has_dark_logo' : 'has_logo']: true, logo_version: stored.logo_version + 1 };
    }
    const { name: _name, primary_color_light: _l, primary_color_dark: _d, ...logos } = stored;
    return Promise.resolve({ data: { ok: true, ...logos } });
  });
  (api.delete as any).mockImplementation((_url: string, config?: { params?: { variant?: string } }) => {
    stored = { ...stored, [config?.params?.variant === 'dark' ? 'has_dark_logo' : 'has_logo']: false, logo_version: stored.logo_version + 1 };
    const { name: _name, primary_color_light: _l, primary_color_dark: _d, ...logos } = stored;
    return Promise.resolve({ data: { ok: true, ...logos } });
  });
});

afterEach(() => {
  vi.useRealTimers();
  auth.rights = null;
  tenantLogos.logoUrl = '/api/public/branding/logo?v=1';
});

describe('AdminBrandingPage workspace name', () => {
  it('says in the hint of the name that the header shows it when the box is ticked', async () => {
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    expect(screen.getByRole('img', {
      name: 'Shown in the header when "Use the workspace name" is ticked, in the browser tab, in e-mails, and when an AI tool connects. The workspace address stays as it is.',
    })).toBeInTheDocument();
  });

  it('sends the name after the pause, then refreshes the header', async () => {
    renderPage();
    const field = await screen.findByRole('textbox', { name: 'Workspace name' });
    expect(field).toHaveValue('Acme');
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();

    fireEvent.change(field, { target: { value: '  Northwind Traders  ' } });
    expect(api.patch).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(api.patch).toHaveBeenCalledWith('/admin/branding/settings', { name: 'Northwind Traders' });
    }, { timeout: 2000 });
    expect(api.patch).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(refreshTenantInfo).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
  });

  it('sends the name when the field is left', async () => {
    renderPage();
    const field = await screen.findByRole('textbox', { name: 'Workspace name' });
    fireEvent.change(field, { target: { value: 'Northwind' } });
    fireEvent.blur(field);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/branding/settings', { name: 'Northwind' }), { timeout: 300 });
  });

  it('sends nothing for an empty name or one over 120 characters, and keeps the error under the field', async () => {
    renderPage();
    const field = await screen.findByRole('textbox', { name: 'Workspace name' });
    fireEvent.change(field, { target: { value: '   ' } });
    expect(screen.getByText('Use 1 to 120 characters.')).toBeInTheDocument();
    fireEvent.change(field, { target: { value: 'A'.repeat(121) } });
    fireEvent.blur(field);
    await wait(900);
    expect(screen.getByText('Use 1 to 120 characters.')).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('shows the stored name again and the refusal under the field when the server refuses it', async () => {
    (api.patch as any).mockRejectedValueOnce(refusal('Workspace name must be 1 to 120 characters'));
    renderPage();
    const field = await screen.findByRole('textbox', { name: 'Workspace name' });
    fireEvent.change(field, { target: { value: 'Refused' } });
    fireEvent.blur(field);
    expect(await screen.findByText('Workspace name must be 1 to 120 characters')).toBeInTheDocument();
    expect(field).toHaveValue('Acme');
    expect(screen.getByText('Not saved')).toBeInTheDocument();
  });
});

describe('AdminBrandingPage colours', () => {
  it('sends a typed colour when the field is left, never during the typing', async () => {
    renderPage();
    const field = await screen.findByRole('textbox', { name: 'Light mode primary' });
    fireEvent.change(field, { target: { value: '#abcdef' } });
    await wait(900);
    expect(api.patch).not.toHaveBeenCalled();
    fireEvent.blur(field);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/branding/settings', { primary_color_light: '#ABCDEF' }));
    await waitFor(() => expect(field).toHaveValue('#ABCDEF'));
    expect(refreshTenantInfo).toHaveBeenCalled();
  });

  it('sends nothing for a colour that is not #RRGGBB', async () => {
    renderPage();
    const field = await screen.findByRole('textbox', { name: 'Dark mode primary' });
    fireEvent.change(field, { target: { value: '#12' } });
    fireEvent.blur(field);
    expect(screen.getByText('Use format #RRGGBB (example: #1F3A5F)')).toBeInTheDocument();
    await wait(100);
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('sends a swatch and Clear at the click', async () => {
    stored = { ...DEFAULTS, primary_color_dark: '#90CAF9' };
    renderPage();
    await screen.findByRole('textbox', { name: 'Light mode primary' });
    fireEvent.click(screen.getByRole('button', { name: '#0D47A1' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/branding/settings', { primary_color_light: '#0D47A1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear the dark mode color' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/branding/settings', { primary_color_dark: null }));
    expect(api.patch).toHaveBeenCalledTimes(2);
  });

  it('writes the contrast alert in the reader\'s language, one sentence per mode', async () => {
    stored = { ...DEFAULTS, primary_color_light: '#00897B' };
    await i18n.changeLanguage('fr');
    try {
      renderPage();
      const alert = await screen.findByRole('alert');
      expect(within(alert).getByText('Le contraste en mode clair est faible (4,32:1 vs texte blanc).')).toBeInTheDocument();
      expect(within(alert).getByText('Le contraste en mode sombre est faible (4,32:1 vs texte blanc, utilise la couleur de repli du mode clair).')).toBeInTheDocument();
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('previews the native picker while it moves, and sends once when it closes', async () => {
    renderPage();
    const field = await screen.findByRole('textbox', { name: 'Light mode primary' });
    expect(screen.getByRole('button', { name: 'Choose the light mode color' })).toBeInTheDocument();
    const picker = document.querySelector<HTMLInputElement>('input[type="color"][data-mode="light"]');
    expect(picker).not.toBeNull();
    fireEvent.input(picker!, { target: { value: '#112233' } });
    fireEvent.input(picker!, { target: { value: '#223344' } });
    expect(field).toHaveValue('#223344');
    await wait(100);
    expect(api.patch).not.toHaveBeenCalled();
    fireEvent.change(picker!);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/branding/settings', { primary_color_light: '#223344' }));
    expect(api.patch).toHaveBeenCalledTimes(1);
  });
});

describe('AdminBrandingPage logos', () => {
  it('sends a chosen file at once, light or dark', async () => {
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    const file = new File(['logo'], 'dark.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Dark mode logo'), { target: { files: [file] } });
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    const [url, body, config] = (api.post as any).mock.calls[0];
    expect(url).toBe('/admin/branding/logo');
    expect((body as FormData).get('file')).toBe(file);
    expect(config.params).toEqual({ variant: 'dark' });
    await waitFor(() => expect(refreshTenantInfo).toHaveBeenCalledTimes(1));
  });

  it('refuses a file over 20 MB without sending it', async () => {
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    const file = new File(['x'], 'large.png', { type: 'image/png' });
    Object.defineProperty(file, 'size', { value: 21 * 1024 * 1024 });
    fireEvent.change(screen.getByLabelText('Light mode logo'), { target: { files: [file] } });
    expect(await screen.findByText('This file is larger than 20 MB.')).toBeInTheDocument();
    await wait(100);
    expect(api.post).not.toHaveBeenCalled();
  });

  it('keeps the stored logo and shows the refusal under its preview', async () => {
    stored = { ...DEFAULTS, has_logo: true, logo_version: 1 };
    (api.post as any).mockRejectedValueOnce(refusal('Unsupported image type. Allowed: PNG, JPG, JPEG, GIF, WEBP', 'UPLOAD_IMAGE_TYPE'));
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    fireEvent.change(screen.getByLabelText('Light mode logo'), { target: { files: [new File(['x'], 'notes.png', { type: 'image/png' })] } });
    expect(await screen.findByText('This image type is not accepted. Use PNG, JPG, GIF or WEBP.')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Logo preview' })).toHaveAttribute('src', '/api/public/branding/logo?v=1');
  });

  it('removes only the dark mode logo, at once', async () => {
    stored = { ...DEFAULTS, has_logo: true, has_dark_logo: true, logo_version: 2 };
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    const removeButtons = screen.getAllByRole('button', { name: 'Remove logo' });
    expect(removeButtons).toHaveLength(2);
    fireEvent.click(removeButtons[1]);
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/admin/branding/logo', { params: { variant: 'dark' } }));
    expect(stored.has_dark_logo).toBe(false);
    await screen.findByRole('checkbox', { name: 'Use the light mode logo' });
  });

  it('shows the dark mode switch only when a light logo exists and no dark one, and saves it at once', async () => {
    const { unmount } = renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    expect(screen.queryByRole('checkbox', { name: 'Use the light mode logo' })).toBeNull();
    unmount();

    stored = { ...DEFAULTS, has_logo: true, logo_version: 1 };
    renderPage();
    const toggle = await screen.findByRole('checkbox', { name: 'Use the light mode logo' });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/branding/settings', { use_logo_in_dark: false }));
    expect(toggle).not.toBeChecked();
  });
});

describe('AdminBrandingPage workspace name in place of the logo', () => {
  const box = () => screen.getByRole('checkbox', { name: 'Use the workspace name' });

  it('shows the product logo in both previews when the workspace has none of its own', async () => {
    tenantLogos.logoUrl = null;
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    const logos = screen.getAllByRole('img', { name: 'Kadratis' });
    expect(logos.map((logo) => logo.getAttribute('src'))).toEqual(['/brand/kadratis-logo-couleur.svg', '/brand/kadratis-logo-inverse.svg']);
    expect(screen.getByText('Dark header preview')).toBeInTheDocument();
  });

  it('shows the product logo in the dark preview when the light logo is kept out of dark mode', async () => {
    stored = { ...DEFAULTS, has_logo: true, logo_version: 1 };
    renderPage();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Use the light mode logo' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/branding/settings', { use_logo_in_dark: false }));
    expect(screen.getByRole('img', { name: 'Logo preview' })).toHaveAttribute('src', '/api/public/branding/logo?v=1');
    expect(screen.getByRole('img', { name: 'Kadratis' })).toHaveAttribute('src', '/brand/kadratis-logo-inverse.svg');
    expect(screen.getByText('Dark header preview')).toBeInTheDocument();
  });

  it('is off by default, and saves at once when ticked', async () => {
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    expect(box()).not.toBeChecked();
    fireEvent.click(box());
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/branding/settings', { use_workspace_name: true }));
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(box()).toBeChecked();
    await waitFor(() => expect(refreshTenantInfo).toHaveBeenCalledTimes(1));
  });

  it('greys the logo fields and the dark mode switch while ticked, with or without a logo of its own', async () => {
    for (const own of [false, true]) {
      stored = { ...DEFAULTS, use_workspace_name: true, ...(own ? { has_logo: true, logo_version: 1 } : {}) };
      tenantLogos.logoUrl = own ? '/api/public/branding/logo?v=1' : null;
      const { unmount } = renderPage();
      await screen.findByRole('textbox', { name: 'Workspace name' });
      expect(box()).toBeChecked();
      expect(screen.getByLabelText('Light mode logo')).toBeDisabled();
      expect(screen.getByLabelText('Dark mode logo')).toBeDisabled();
      screen.getAllByRole('button', { name: 'Remove logo' }).forEach((button) => expect(button).toBeDisabled());
      if (own) expect(screen.getByRole('checkbox', { name: 'Use the light mode logo' })).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Light mode logo'), { target: { files: [new File(['logo'], 'logo.png', { type: 'image/png' })] } });
      await wait(100);
      expect(api.post).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('shows the refusal under the box, tied to it, and the stored choice again', async () => {
    (api.patch as any).mockRejectedValueOnce(refusal('use_workspace_name must be a boolean value'));
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    fireEvent.click(box());
    const message = await screen.findByText('use_workspace_name must be a boolean value');
    await waitFor(() => expect(box()).not.toBeChecked());
    expect(box()).toHaveAttribute('aria-invalid', 'true');
    expect(message.id).toBeTruthy();
    expect(box().getAttribute('aria-describedby')?.split(' ')).toContain(message.id);
  });

  it('saves at once when unticked', async () => {
    stored = { ...DEFAULTS, use_workspace_name: true };
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    expect(box()).toBeChecked();
    fireEvent.click(box());
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/branding/settings', { use_workspace_name: false }));
    expect(box()).not.toBeChecked();
    expect(screen.getByLabelText('Light mode logo')).not.toBeDisabled();
  });

  it('says in a hint, while ticked only, that the logos have no effect', async () => {
    const hint = 'While this box is ticked, the logos and the dark mode switch have no effect.';
    stored = { ...DEFAULTS, has_logo: true, logo_version: 1 };
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    expect(screen.queryByRole('img', { name: hint })).toBeNull();
    fireEvent.click(box());
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/branding/settings', { use_workspace_name: true }));
    const icon = screen.getByRole('img', { name: hint });
    // Reachable by the keyboard.
    expect(icon).toHaveAttribute('tabindex', '0');
    expect(screen.getAllByRole('img', { name: hint })).toHaveLength(1);
  });

  it('greys the previews while ticked, and they keep showing the stored logos', async () => {
    stored = { ...DEFAULTS, has_logo: true, logo_version: 1, use_workspace_name: true };
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    const preview = screen.getByRole('img', { name: 'Logo preview' });
    expect(preview).toHaveAttribute('src', '/api/public/branding/logo?v=1');
    expect(preview.closest('[data-logo-previews]')).toHaveStyle({ opacity: '0.5' });
    // The pills use the application's disabled style.
    expect(screen.getByLabelText('Light mode logo').closest('label')).toHaveClass('Mui-disabled');
  });

  it('is offered to restore when it is the only change from the default', async () => {
    stored = { ...DEFAULTS, use_workspace_name: true };
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    expect(screen.getByRole('button', { name: 'Restore the default visual identity' })).toBeInTheDocument();
  });
});

describe('AdminBrandingPage restore the default visual identity', () => {
  it('is not offered on the default identity', async () => {
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    expect(screen.queryByRole('button', { name: 'Restore the default visual identity' })).toBeNull();
    expect(screen.queryByText('Logo version', { exact: false })).toBeNull();
  });

  it('asks first: Cancel sends nothing, Restore sends the restore and reads the settings again', async () => {
    stored = { ...DEFAULTS, has_logo: true, logo_version: 3, primary_color_light: '#0D47A1' };
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    const pill = screen.getByRole('button', { name: 'Restore the default visual identity' });

    fireEvent.click(pill);
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Restore the default visual identity?')).toBeInTheDocument();
    expect(within(dialog).getByText('Both logos and the custom colors are removed, and the header shows the Kadratis logo. The workspace name stays.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.post).not.toHaveBeenCalled();

    fireEvent.click(pill);
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/branding/reset', {}));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Light mode primary' })).toHaveValue(''));
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(refreshTenantInfo).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Restore the default visual identity' })).toBeNull());
  });
});

describe('AdminBrandingPage for an organisation reader', () => {
  beforeEach(() => {
    auth.rights = { organization: 'reader' };
    stored = { ...DEFAULTS, has_logo: true, logo_version: 1, primary_color_light: '#1A6B7A' };
  });

  it('shows the same fields read-only, with no button, picker or save', async () => {
    renderPage();
    const name = await screen.findByRole('textbox', { name: 'Workspace name' });
    expect(name).toHaveValue('Acme');
    expect(name).toHaveAttribute('readonly');
    expect(screen.getByRole('textbox', { name: 'Light mode primary' })).toHaveAttribute('readonly');
    expect(screen.getByRole('textbox', { name: 'Dark mode primary' })).toHaveAttribute('readonly');
    expect(screen.getByRole('checkbox', { name: 'Use the light mode logo' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Use the workspace name' })).toBeDisabled();
    expect(screen.getByRole('img', { name: 'Logo preview' })).toBeInTheDocument();
    // No restore, logo upload or removal, colour picker, swatch or clear.
    expect(buttonsButHistory()).toHaveLength(0);
    expect(document.querySelectorAll('input[type="color"]')).toHaveLength(0);
    expect(document.querySelectorAll('input[type="file"]')).toHaveLength(0);
    expect(screen.queryByRole('status')).toBeNull();

    fireEvent.change(name, { target: { value: 'Typed' } });
    fireEvent.blur(name);
    await wait(100);
    expect(api.post).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it('shows the box ticked and greyed, and sends nothing when it is clicked', async () => {
    stored = { ...stored, use_workspace_name: true };
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    const box = screen.getByRole('checkbox', { name: 'Use the workspace name' });
    expect(box).toBeChecked();
    expect(box).toBeDisabled();
    fireEvent.click(box);
    await wait(100);
    expect(api.patch).not.toHaveBeenCalled();
    expect(buttonsButHistory()).toHaveLength(0);
  });

  it('refuses the page to users:admin alone, and does not read the settings', async () => {
    auth.rights = { users: 'admin' };
    renderPage();
    expect(await screen.findByText('Access denied')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Workspace name' })).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
  });
});

describe('AdminBrandingPage load failure', () => {
  it('shows the error alone, with no field', async () => {
    (api.get as any).mockRejectedValueOnce(Object.assign(new Error('x'), { response: { status: 500, data: {} } }));
    renderPage();
    expect(await screen.findByText('Failed to load branding settings.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(buttonsButHistory()).toHaveLength(0);
  });
});

describe('AdminBrandingPage gestures while a save is on its way', () => {
  // Each PATCH stays on its way until `releaseAll()`, then lands in the order it was sent.
  let waiting: Array<() => void>;
  const releaseAll = async () => {
    await act(async () => {
      while (waiting.length > 0) waiting.shift()!();
    });
  };

  beforeEach(() => {
    waiting = [];
    stored = { ...DEFAULTS, has_logo: true, logo_version: 1 };
    (api.patch as any).mockImplementation((_url: string, body: Record<string, unknown>) => new Promise((resolve) => {
      waiting.push(() => {
        stored = { ...stored, ...body } as Stored;
        resolve({ data: { ok: true, ...stored } });
      });
    }));
  });

  const lastSent = () => (api.patch as any).mock.calls.at(-1)?.[1];

  it('sends the switch back to the stored value when it is clicked twice quickly', async () => {
    renderPage();
    const toggle = await screen.findByRole('checkbox', { name: 'Use the light mode logo' });
    fireEvent.click(toggle);
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    fireEvent.click(toggle);
    await releaseAll();
    await wait(300);
    expect(api.patch).toHaveBeenCalledTimes(2);
    await releaseAll();
    expect(lastSent()).toEqual({ use_logo_in_dark: true });
    expect(stored.use_logo_in_dark).toBe(true);
    expect(toggle).toBeChecked();
  });

  it('sends Clear after a swatch still on its way', async () => {
    renderPage();
    const field = await screen.findByRole('textbox', { name: 'Light mode primary' });
    fireEvent.click(screen.getByRole('button', { name: '#0D47A1' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Clear the light mode color' }));
    await releaseAll();
    await wait(300);
    expect(api.patch).toHaveBeenCalledTimes(2);
    await releaseAll();
    expect(lastSent()).toEqual({ primary_color_light: null });
    expect(stored.primary_color_light).toBeNull();
    expect(field).toHaveValue('');
  });

  it('sends the stored name typed again while the new one is on its way', async () => {
    renderPage();
    const field = await screen.findByRole('textbox', { name: 'Workspace name' });
    fireEvent.change(field, { target: { value: 'Northwind' } });
    fireEvent.blur(field);
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    fireEvent.change(field, { target: { value: 'Acme' } });
    fireEvent.blur(field);
    await releaseAll();
    await wait(300);
    expect(api.patch).toHaveBeenCalledTimes(2);
    await releaseAll();
    expect(lastSent()).toEqual({ name: 'Acme' });
    expect(stored.name).toBe('Acme');
    expect(field).toHaveValue('Acme');
  });
});

describe('AdminBrandingPage while the default visual identity is restored', () => {
  it('keeps the fields and the buttons out of reach until the restore answers', async () => {
    stored = { ...DEFAULTS, has_logo: true, logo_version: 1, primary_color_light: '#0D47A1' };
    let answer: (() => void) | null = null;
    (api.post as any).mockImplementation(() => new Promise((resolve) => {
      answer = () => {
        stored = { ...DEFAULTS, name: stored.name, logo_version: stored.logo_version + 1 };
        resolve({ data: { ok: true } });
      };
    }));
    renderPage();
    const name = await screen.findByRole('textbox', { name: 'Workspace name' });
    fireEvent.click(screen.getByRole('button', { name: 'Restore the default visual identity' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/branding/reset', {}));
    expect(name).toHaveAttribute('readonly');
    expect(screen.getByRole('textbox', { name: 'Light mode primary' })).toHaveAttribute('readonly');
    expect(screen.getByRole('checkbox', { name: 'Use the light mode logo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '#0D47A1' })).toBeDisabled();
    screen.getAllByRole('button', { name: 'Remove logo' }).forEach((button) => expect(button).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Restore the default visual identity' })).toBeDisabled();
    fireEvent.change(name, { target: { value: 'Typed meanwhile' } });
    fireEvent.blur(name);
    await act(async () => { answer!(); });
    await waitFor(() => expect(name).not.toHaveAttribute('readonly'));
    expect(name).toHaveValue('Acme');
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('is not offered when only the hidden dark mode switch differs from the default', async () => {
    stored = { ...DEFAULTS, use_logo_in_dark: false };
    renderPage();
    await screen.findByRole('textbox', { name: 'Workspace name' });
    expect(screen.queryByRole('checkbox', { name: 'Use the light mode logo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Restore the default visual identity' })).toBeNull();
  });
});
