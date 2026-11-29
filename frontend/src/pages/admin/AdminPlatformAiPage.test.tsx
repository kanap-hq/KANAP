import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminPlatformAiPage from './AdminPlatformAiPage';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import { KanapDialogProvider } from '../../components/design';

// The platform console names the included model's provider and where it processes data,
// as workspaces see them; changing either asks every workspace to confirm again, so the
// console says so before saving.

vi.mock('../../api', () => ({
  default: {
    get: vi.fn(),
    patch: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
  },
}));

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ claims: { isPlatformAdmin: true, isGlobalAdmin: true } }),
}));
const refresh = vi.hoisted(() => ({ fn: null as null | (() => Promise<boolean>) }));
vi.mock('../../config/FeaturesContext', () => ({
  useFeatures: () => ({ isSingleTenant: false, refresh: refresh.fn }),
}));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ isPlatformHost: true }) }));
vi.mock('../../auth/dataAccess', () => ({ useDataAccessLimited: () => false }));

// As `GET admin/installation/ai` answers on the platform host.
const INSTALLATION = {
  encryption_available: true,
  settings: {
    web_search_api_key: { has_value: true, stored_unreadable: false, source: 'database', locked: false, file_unreadable: false },
    chat_max_tokens: { value: 16384, default: 16384, source: 'default', locked: false, file_unreadable: false, min: 1024, max: 128000 },
    ticket_max_images: { value: 5, default: 5, source: 'default', locked: false, file_unreadable: false, min: 1, max: 10 },
    ticket_max_image_bytes: { value: 20971520, default: 20971520, source: 'default', locked: false, file_unreadable: false, min: 1048576, max: 52428800 },
  },
};

let config: Record<string, unknown>;

function platformConfig(overrides: Record<string, unknown>) {
  return {
    id: 'platform-1',
    provider: 'anthropic',
    model: 'claude-included-1',
    endpoint_url: null,
    rate_limit_tenant_per_minute: 30,
    rate_limit_user_per_hour: 60,
    updated_at: '2026-10-01T10:00:00.000Z',
    updated_by: null,
    has_api_key: true,
    disclosure_name: 'Anthropic',
    disclosure_location: 'US',
    disclosure_key: 'Anthropic|US',
    ...overrides,
  };
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <KanapDialogProvider>
            <AdminPlatformAiPage />
          </KanapDialogProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

// The form is shown as soon as the configuration query resolves, still holding
// the empty form. The loaded values are copied in an effect after that render,
// so a field can be found while it is still empty. The model is set on every
// configuration this file loads, including a first identity with no shown name,
// and the empty form leaves it blank.
async function renderLoadedPage() {
  renderPage();
  const model = config.model;
  if (typeof model !== 'string' || model.length === 0) {
    throw new Error('renderLoadedPage waits on the loaded model, which this configuration does not set.');
  }
  await screen.findByDisplayValue(model);
}

/** The included model's card: its fields, Test and Save. */
const providerCard = () => screen.getByRole('region', { name: 'Built-in AI provider' });
const saveCard = () => fireEvent.click(within(providerCard()).getByRole('button', { name: 'Save' }));

const ASK_AGAIN = 'Every workspace that uses the included model will be asked to confirm again before its next AI request.';
const MISSING = 'Enter the provider name and the processing location shown to customers before saving.';
// As `GET /admin/ai/config` answers them (platform-ai-limits.ts).
const LIMIT_BOUNDS = {
  rate_limit_tenant_per_minute: { min: 1, max: 1000 },
  rate_limit_user_per_hour: { min: 1, max: 10000 },
  monthly_message_limit: { min: 0, max: 1000000 },
};

describe('AdminPlatformAiPage included model identity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    refresh.fn = vi.fn(async () => true);
    config = platformConfig({});
    (api.get as any).mockImplementation((url: string) => {
      if (url === '/admin/installation/ai') return Promise.resolve({ data: INSTALLATION });
      if (url === '/admin/ai/config') {
        return Promise.resolve({
          data: {
            config,
            available_providers: [{ id: 'anthropic', label: 'Anthropic', description: '', capabilities: {} }],
            free_monthly_message_limit: 100,
            limit_bounds: LIMIT_BOUNDS,
            usage: [],
          },
        });
      }
      throw new Error(`Unexpected GET ${url}`);
    });
    (api.patch as any).mockImplementation(async (_url: string, body: Record<string, unknown>) => ({ data: { config: { ...config, ...body } } }));
  });

  it('shows the provider name and the processing location, with locations named in the interface language', async () => {
    await renderLoadedPage();
    const name = screen.getByLabelText('Provider name shown to customers');
    expect(name).toHaveValue('Anthropic');
    const location = screen.getByRole('combobox', { name: 'Where data is processed' });
    expect(location).toHaveTextContent('United States');

    fireEvent.mouseDown(location);
    const listbox = await screen.findByRole('listbox');
    for (const label of ['European Union', 'United States', 'United Kingdom', 'Switzerland', 'Canada', 'Japan', 'Australia', 'Singapore', 'India', 'China']) {
      expect(within(listbox).getByRole('option', { name: label })).toBeInTheDocument();
    }
  });

  it('asks before saving a new provider name or location, then saves it', async () => {
    await renderLoadedPage();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Where data is processed' }));
    fireEvent.click(await screen.findByRole('option', { name: 'European Union' }));
    saveCard();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(ASK_AGAIN)).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save and ask again' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/ai/config', { disclosure_location: 'EU' }));
  });

  it('saves a new model without asking: workspaces keep their confirmation', async () => {
    await renderLoadedPage();
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'claude-included-2' } });
    saveCard();

    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/ai/config', { model: 'claude-included-2' }));
    expect(screen.queryByText(ASK_AGAIN)).not.toBeInTheDocument();
  });

  it('sends the shown name and location again with a new endpoint, after asking', async () => {
    await renderLoadedPage();
    fireEvent.change(screen.getByLabelText('Endpoint URL'), { target: { value: 'https://llm-gateway.example.com/v1' } });
    saveCard();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(ASK_AGAIN)).toBeInTheDocument();
    expect(within(dialog).getByText('Workspaces will see: Anthropic, processing location: United States.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save and ask again' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/ai/config', {
      endpoint_url: 'https://llm-gateway.example.com/v1',
      disclosure_name: 'Anthropic',
      disclosure_location: 'US',
    }));
  });

  it('stops a new endpoint saved without the shown name and location, and flags both fields', async () => {
    config = platformConfig({ disclosure_name: null, disclosure_location: null, disclosure_key: null });
    await renderLoadedPage();
    const location = screen.getByRole('combobox', { name: 'Where data is processed' });
    expect(location).toHaveTextContent('e.g. United States');
    fireEvent.mouseDown(location);
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).queryByRole('option', { name: 'Not set' })).not.toBeInTheDocument();
    fireEvent.keyDown(listbox, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Endpoint URL'), { target: { value: 'https://llm-gateway.example.com/v1' } });
    saveCard();

    expect(await screen.findByText(MISSING)).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Provider name shown to customers')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('combobox', { name: 'Where data is processed' }).closest('.MuiInputBase-root')).toHaveClass('Mui-error');

    // Filled in: saved with the change.
    fireEvent.change(screen.getByLabelText('Provider name shown to customers'), { target: { value: 'Anthropic' } });
    expect(screen.getByLabelText('Provider name shown to customers')).toHaveAttribute('aria-invalid', 'false');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Where data is processed' }));
    fireEvent.click(await screen.findByRole('option', { name: 'United States' }));
    saveCard();
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/ai/config', {
      endpoint_url: 'https://llm-gateway.example.com/v1',
      disclosure_name: 'Anthropic',
      disclosure_location: 'US',
    }));
  });

  it('stops a save that empties the shown name', async () => {
    await renderLoadedPage();
    fireEvent.change(screen.getByLabelText('Provider name shown to customers'), { target: { value: '  ' } });
    saveCard();

    expect(await screen.findByText(MISSING)).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Provider name shown to customers')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('combobox', { name: 'Where data is processed' }).closest('.MuiInputBase-root')).not.toHaveClass('Mui-error');
  });

  it('fills the identity for the first time without asking', async () => {
    config = platformConfig({ disclosure_name: null, disclosure_location: null, disclosure_key: null });
    await renderLoadedPage();
    fireEvent.change(screen.getByLabelText('Provider name shown to customers'), { target: { value: ' Anthropic ' } });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Where data is processed' }));
    fireEvent.click(await screen.findByRole('option', { name: 'United States' }));
    saveCard();

    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/ai/config', {
      disclosure_name: 'Anthropic',
      disclosure_location: 'US',
    }));
    expect(screen.queryByText(ASK_AGAIN)).not.toBeInTheDocument();
  });

  it('saves the rates and the included messages on their own, without a Save button', async () => {
    (api.put as any).mockResolvedValue({ data: { free_monthly_message_limit: 250 } });
    await renderLoadedPage();
    const limits = screen.getByRole('region', { name: 'Limits of the included model' });
    expect(within(limits).queryByRole('button')).not.toBeInTheDocument();
    const type = (name: string, value: string) => {
      const field = within(limits).getByRole('textbox', { name });
      fireEvent.focus(field);
      fireEvent.change(field, { target: { value } });
      fireEvent.blur(field);
      return field;
    };
    expect(within(limits).getByRole('textbox', { name: 'Rate limit per organization / minute' })).toHaveValue('30');
    type('Rate limit per organization / minute', '45');
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/ai/config', { rate_limit_tenant_per_minute: 45 }));
    const zero = type('Rate limit per person / hour', '0');
    expect(await within(limits).findByText('Enter a whole number from 1 to 10000.')).toBeInTheDocument();
    expect(zero).toHaveAttribute('aria-invalid', 'true');
    type('Monthly messages included per organization', '250');
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/admin/ai/free-message-limit', { monthly_message_limit: 250 }));
    expect(api.patch).toHaveBeenCalledTimes(1);
  });

  it('sends the stored rate again when it is typed back while another rate is on its way', async () => {
    let release: (() => void) | null = null;
    (api.patch as any).mockImplementation(async (_url: string, body: Record<string, unknown>) => {
      if (body.rate_limit_tenant_per_minute === 45) await new Promise<void>((resolve) => { release = resolve; });
      return { data: { config: { ...config, ...body } } };
    });
    await renderLoadedPage();
    const limits = screen.getByRole('region', { name: 'Limits of the included model' });
    const field = within(limits).getByRole('textbox', { name: 'Rate limit per organization / minute' });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '45' } });
    fireEvent.blur(field);
    await waitFor(() => expect(release).not.toBeNull());
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '30' } });
    fireEvent.blur(field);
    await act(async () => { release!(); });
    await waitFor(() => expect(api.patch).toHaveBeenLastCalledWith('/admin/ai/config', { rate_limit_tenant_per_minute: 30 }));
    expect(api.patch).toHaveBeenCalledTimes(2);
    expect(field).toHaveValue('30');
  });

  it('refuses a limit above its bound under the field without sending it, and writes the server refusal there', async () => {
    (api.put as any).mockRejectedValue(Object.assign(new Error('Request failed'), {
      response: { status: 400, data: { code: 'AI_LIMIT_OUT_OF_RANGE', message: 'monthly_message_limit must be a whole number from 0 to 1000000.', params: { min: 0, max: 1000000 } } },
    }));
    await renderLoadedPage();
    const limits = screen.getByRole('region', { name: 'Limits of the included model' });
    const tenant = within(limits).getByRole('textbox', { name: 'Rate limit per organization / minute' });
    fireEvent.focus(tenant);
    fireEvent.change(tenant, { target: { value: '99999999999' } });
    fireEvent.blur(tenant);
    expect(await within(limits).findByText('Enter a whole number from 1 to 1000.')).toBeInTheDocument();
    expect(tenant).toHaveAttribute('aria-invalid', 'true');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(api.patch).not.toHaveBeenCalled();

    // A refusal of the server (a page older than the bounds) reads the same under its field.
    const monthly = within(limits).getByRole('textbox', { name: 'Monthly messages included per organization' });
    fireEvent.focus(monthly);
    fireEvent.change(monthly, { target: { value: '500' } });
    fireEvent.blur(monthly);
    expect(await within(limits).findByText('Enter a whole number from 0 to 1000000.')).toBeInTheDocument();
  });

  it('greys the rates until the included model is saved', async () => {
    config = null as unknown as Record<string, unknown>;
    renderPage();
    const limits = await screen.findByRole('region', { name: 'Limits of the included model' });
    expect(within(limits).getByRole('textbox', { name: 'Rate limit per organization / minute' })).toBeDisabled();
    expect(within(limits).getByRole('textbox', { name: 'Rate limit per person / hour' })).toBeDisabled();
    expect(within(limits).getAllByRole('img', { name: 'Available once the included model is saved.' })).toHaveLength(2);
    expect(within(limits).getByRole('textbox', { name: 'Monthly messages included per organization' })).toBeEnabled();
  });

  it('goes back to the saved web search key with Cancel or Escape after Replace', async () => {
    await renderLoadedPage();
    const card = (await screen.findByRole('heading', { name: 'Web search key' })).closest('section') as HTMLElement;
    expect(within(card).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Replace Brave Search API key' }));
    fireEvent.change(within(card).getByLabelText('Brave Search API key'), { target: { value: 'typed-not-saved' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Cancel' }));
    expect(within(card).getByLabelText('Brave Search API key')).toBeDisabled();
    expect(within(card).getByRole('button', { name: 'Replace Brave Search API key' })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Save' })).toBeDisabled();

    fireEvent.click(within(card).getByRole('button', { name: 'Replace Brave Search API key' }));
    fireEvent.keyDown(within(card).getByLabelText('Brave Search API key'), { key: 'Escape' });
    expect(within(card).getByRole('button', { name: 'Replace Brave Search API key' })).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('puts the included model card back to its saved values with Cancel', async () => {
    await renderLoadedPage();
    expect(within(providerCard()).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'claude-included-2' } });
    fireEvent.click(within(providerCard()).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Model')).toHaveValue('claude-included-1');
    expect(within(providerCard()).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(within(providerCard()).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('sets the web search key and the three limits of the installation, without the word installation', async () => {
    await renderLoadedPage();
    const card = (await screen.findByRole('heading', { name: 'Web search key' })).closest('section') as HTMLElement;
    expect(within(card).getByRole('button', { name: 'Replace Brave Search API key' })).toBeInTheDocument();
    const limits = screen.getByRole('region', { name: 'Answers and ticket images' });
    expect(within(limits).getByRole('textbox', { name: 'Maximum length of a Kad answer (tokens)' })).toHaveAttribute('placeholder', '16384');
    expect(screen.queryByText('installation')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Current month usage' })).toBeInTheDocument();
  });
});
