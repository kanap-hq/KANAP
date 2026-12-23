import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminAiPage from './AdminAiPage';
import { formatShortInstantDate } from '../../lib/dateFormat';
import { createAppTheme } from '../../config/ThemeContext';
import api from '../../api';
import { KanapDialogProvider } from '../../components/design';
import { AGENT_NAME, PRODUCT_NAME } from '../../config/product';

vi.mock('../../api', () => ({
  default: {
    get: vi.fn(),
    patch: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

const featuresState = vi.hoisted(() => ({
  builtinAiProvider: false,
  aiMcp: true,
  singleTenant: false,
  refresh: null as null | (() => Promise<boolean>),
}));
vi.mock('../../config/FeaturesContext', () => ({
  useFeatures: () => ({
    config: {
      features: {
        aiSettings: true,
        aiWebSearch: false,
        aiMcp: featuresState.aiMcp,
        builtinAiProvider: featuresState.builtinAiProvider,
      },
    },
    isSingleTenant: featuresState.singleTenant,
    refresh: featuresState.refresh,
  }),
}));

// The rights of the person on the page: the resources they hold at least at the level asked
// (`admin` only for those listed in `admin`), and whether they are an Administrator.
const authState = vi.hoisted(() => ({
  resources: ['ai_settings', 'ai_mcp'] as string[],
  readOnly: [] as string[],
  globalAdmin: false,
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string, level?: string) => authState.resources.includes(resource)
      && !(level === 'admin' && authState.readOnly.includes(resource)),
    claims: { isGlobalAdmin: authState.globalAdmin, isPlatformAdmin: false },
  }),
}));
vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ isPlatformHost: false }) }));
vi.mock('../../auth/dataAccess', () => ({ useDataAccessLimited: () => false }));

function renderPage() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <KanapDialogProvider>
            <AdminAiPage />
          </KanapDialogProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

/** The MCP journal: closed, last on the page, its calls loaded once it is opened. */
async function openJournal() {
  const toggle = await screen.findByRole('button', { name: 'MCP journal' });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect((api.get as any).mock.calls.some(([url]: [string]) => url === '/ai/admin/mcp-audit')).toBe(false);
  fireEvent.click(toggle);
}

// The rows of the MCP keys card; each test that sets them puts back the empty list.
let adminKeys: any[] = [];

const EMPTY_JOURNAL = { items: [], limit: 25, offset: 0, has_more: false, facets: { people: [], keys: [] } };
// The MCP journal page the server answers; each test that sets it puts back the empty one.
let journalPage: any = EMPTY_JOURNAL;

describe('AdminAiPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    featuresState.builtinAiProvider = false;
    featuresState.aiMcp = true;
    featuresState.singleTenant = false;
    featuresState.refresh = vi.fn(async () => true);
    authState.resources = ['ai_settings', 'ai_mcp'];
    authState.readOnly = [];
    authState.globalAdmin = false;

    (api.get as any).mockImplementation((url: string) => {
      switch (url) {
        case '/ai/settings':
          return Promise.resolve({
            data: {
              instance_features: { ai_chat: true, ai_mcp: true, ai_settings: true, ai_web_search: true },
              settings: {
                chat_enabled: true,
                mcp_enabled: true,
                chat_model_config_id: 'model-1',
                mcp_key_max_lifetime_days: 30,
                conversation_retention_days: 14,
                web_search_enabled: true,
                glpi_enabled: true,
                glpi_url: 'https://glpi.internal/',
                has_glpi_user_token: true,
                has_glpi_app_token: true,
                provider_secret_writable: true,
                provider_validation_errors: [],
                chat_ready: true,
                created_at: '2026-03-21T10:00:00.000Z',
                updated_at: '2026-03-21T10:00:00.000Z',
              },
              available_providers: [
                {
                  id: 'openai',
                  label: 'OpenAI',
                  description: 'OpenAI API',
                  capabilities: {
                    supportsStreaming: true,
                    supportsToolCalling: true,
                    requiresApiKey: true,
                    allowsCustomEndpoint: true,
                  },
                },
              ],
            },
          });
        case '/ai/model-configs':
          return Promise.resolve({
            data: {
              model_configs: [
                {
                  id: 'model-1',
                  name: 'Claude production',
                  provider: 'anthropic',
                  model: 'claude-sonnet-5',
                  endpoint_url: null,
                  has_api_key: true,
                  supports_vision: true,
                  price_input_eur_per_mtok: 3,
                  price_output_eur_per_mtok: 15,
                  llm_timeout_ms: null,
                  status: 'active',
                  is_default: true,
                  used_by: { chat: true, agents: [] },
                  messages_this_month: 12,
                  validation_errors: [],
                  created_at: '2026-03-21T10:00:00.000Z',
                  updated_at: '2026-03-21T10:00:00.000Z',
                },
              ],
              secret_writable: true,
            },
          });
        case '/ai/admin/keys':
          return Promise.resolve({ data: adminKeys });
        case '/ai/admin/mcp-audit':
          return Promise.resolve({ data: journalPage });
        default:
          throw new Error(`Unexpected GET ${url}`);
      }
    });
  });

  it('renders the model selector with the assigned registry model and no usage overview', async () => {
    renderPage();

    await screen.findByRole('heading', { name: 'Model' });
    expect(await screen.findByText(`Model used by ${AGENT_NAME}`)).toBeInTheDocument();
    expect(await screen.findByText('Claude production')).toBeInTheDocument();
    expect(await screen.findByText('No MCP keys or connections.')).toBeInTheDocument();
    // The token/usage overview moved to the dedicated Usage & costs page.
    expect(screen.queryByText('Usage Overview')).not.toBeInTheDocument();
    expect(screen.queryByText('Token usage')).not.toBeInTheDocument();
  });

  it('says where models are managed in the help of the model row, which the keyboard opens', async () => {
    renderPage();

    const hint = await screen.findByRole('img', { name: 'Models are managed on the AI models page.' });
    expect(hint).toHaveAttribute('tabindex', '0');
    const label = screen.getByText(`Model used by ${AGENT_NAME}`);
    expect(label.parentElement).toContainElement(hint);
    // No sentence under the select any more.
    expect(screen.queryByRole('link', { name: 'AI models page' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Models are managed on the/)).not.toBeInTheDocument();
    // Reached with Tab: the tooltip opens on a keyboard focus.
    fireEvent.keyDown(document.body, { key: 'Tab' });
    act(() => { hint.focus(); });
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Models are managed on the AI models page.');
  });

  it('tells a key from a connection, with the client and its return host', async () => {
    adminKeys = [
      {
        id: 'k1', label: 'Laptop', key_prefix: 'abcd1234', credential_kind: 'api_key', created_at: '2026-10-01T10:00:00.000Z',
        expires_at: null, last_used_at: null, revoked_at: null,
      },
      {
        id: 'k2', label: 'Claude', key_prefix: 'efgh5678', credential_kind: 'oauth', oauth_client_name: 'Claude',
        oauth_redirect_host: 'claude.ai', created_at: '2026-10-14T10:00:00.000Z', expires_at: null,
        last_used_at: '2026-10-27T09:37:00.000Z', revoked_at: null, user_name: 'Sophie Laurent',
      },
    ];
    renderPage();

    expect(await screen.findByText('API key')).toBeInTheDocument();
    // A connection names the person who approved it.
    expect(screen.getByRole('columnheader', { name: 'Person' })).toBeInTheDocument();
    expect(screen.getByText('Sophie Laurent')).toBeInTheDocument();
    expect(screen.getByText('Connection')).toBeInTheDocument();
    expect(screen.getByText('· claude.ai')).toBeInTheDocument();
    expect(screen.getByText('abcd1234')).toBeInTheDocument();
    // A connection has no key to show.
    expect(screen.queryByText('efgh5678')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/add this address as a custom connector/)).toBeInTheDocument();
    adminKeys = [];
  });

  it('revokes a key only after a confirmation that names it and says access stops at once', async () => {
    adminKeys = [
      {
        id: 'k1', label: 'Laptop', key_prefix: 'abcd1234', credential_kind: 'api_key', created_at: '2026-10-01T10:00:00.000Z',
        expires_at: null, last_used_at: null, revoked_at: null,
      },
      {
        id: 'k2', label: 'Claude', key_prefix: 'efgh5678', credential_kind: 'oauth', oauth_client_name: 'Claude',
        oauth_redirect_host: 'claude.ai', created_at: '2026-10-14T10:00:00.000Z', expires_at: null, last_used_at: null, revoked_at: null,
      },
    ];
    (api.delete as any).mockResolvedValue({ data: { id: 'k1', revoked_at: '2026-10-27T10:00:00.000Z' } });
    renderPage();

    const revokeKey = await screen.findByRole('button', { name: 'Revoke Laptop' });
    expect(screen.getByRole('button', { name: 'Revoke Claude' })).toBeInTheDocument();
    // Neither icon says "delete".
    expect(document.querySelector('[data-testid="DeleteOutlineIcon"]')).toBeNull();
    expect(within(revokeKey).getByTestId('KeyOffOutlinedIcon')).toBeInTheDocument();

    fireEvent.click(revokeKey);
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Revoke Laptop?')).toBeInTheDocument();
    expect(within(dialog).getByText(/loses its access at once/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.delete).not.toHaveBeenCalled();

    fireEvent.click(revokeKey);
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/ai/admin/keys/k1'));
    adminKeys = [];
  });

  it('shows the MCP journal with the cause of a refusal, its filters and its pages', async () => {
    const item = (overrides: Record<string, unknown>) => ({
      tool_execution_id: 'te-1', user_id: 'u1', user_name: 'Ana Silva', ai_api_key_id: 'k1', key_label: 'Laptop',
      key_kind: 'api_key', oauth_client_name: null, capability_name: 'search_all', result: 'completed', reason: null,
      duration_ms: 182, tool_created_at: '2026-10-27T09:15:00.000Z', input_summary: null,
      ...overrides,
    });
    journalPage = {
      items: [
        item({}),
        item({ tool_execution_id: 'te-2', capability_name: 'prepare_mutation_plan', result: 'refused', reason: 'read_only', duration_ms: 3 }),
        item({ tool_execution_id: 'te-3', key_kind: 'oauth', key_label: 'Claude', oauth_client_name: 'Claude', ai_api_key_id: 'k2', result: 'refused', reason: 'key_revoked' }),
      ],
      limit: 25,
      offset: 0,
      has_more: true,
      facets: {
        people: [{ id: 'u1', name: 'Ana Silva' }],
        keys: [{ id: 'k1', label: 'Laptop', credential_kind: 'api_key', oauth_client_name: null, user_id: 'u1', revoked: false }],
      },
    };
    renderPage();

    await openJournal();
    const rows = await screen.findAllByTestId('mcp-journal-row');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText('Ana Silva')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Laptop')).toBeInTheDocument();
    expect(within(rows[0]).getByText('search_all')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Completed')).toBeInTheDocument();
    expect(within(rows[0]).getByText('182 ms')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Refused')).toBeInTheDocument();
    expect(within(rows[1]).getByText(/The server only reads/)).toBeInTheDocument();
    expect(within(rows[2]).getByText('Claude')).toBeInTheDocument();
    expect(within(rows[2]).getByText(/Revoked key/)).toBeInTheDocument();

    const journalCalls = () => (api.get as any).mock.calls.filter(([url]: [string]) => url === '/ai/admin/mcp-audit');
    // The last 7 days by default, newest first, 25 a page.
    const first = journalCalls()[0][1].params;
    expect(first).toMatchObject({ limit: 25, offset: 0 });
    expect(Date.now() - new Date(first.from).getTime()).toBeGreaterThan(6.9 * 86_400_000);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(journalCalls().at(-1)[1].params).toMatchObject({ offset: 25 }));

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Result' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Refused' }));
    await waitFor(() => expect(journalCalls().at(-1)[1].params).toMatchObject({ result: 'refused', offset: 0 }));
    fireEvent.click(screen.getByRole('option', { name: 'Failed' }));
    await waitFor(() => expect(journalCalls().at(-1)[1].params).toMatchObject({ result: 'refused,failed', offset: 0 }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Person' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Ana Silva' }));
    await waitFor(() => expect(journalCalls().at(-1)[1].params).toMatchObject({ user_id: 'u1', result: 'refused,failed' }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Period' }));
    fireEvent.click(await screen.findByRole('option', { name: 'All time' }));
    await waitFor(() => expect(journalCalls().at(-1)[1].params.from).toBeUndefined());
    journalPage = EMPTY_JOURNAL;
  });

  it('opens a journal line on its arguments and full cause, and names keys and connections as the keys table does', async () => {
    const cause = 'Invalid input for search_all: unknown field "password" (accepted: query, entity_types, limit).';
    journalPage = {
      items: [
        {
          // The key and its owner were deleted after the call (ON DELETE SET NULL); the duration is unknown.
          tool_execution_id: 'te-1', user_id: null, user_name: null, ai_api_key_id: null, key_label: null,
          key_kind: null, oauth_client_name: null, oauth_redirect_host: null, capability_name: 'search_all',
          result: 'refused', reason: 'key_revoked', error_message: 'MCP API key has been revoked.', duration_ms: null,
          tool_created_at: '2026-10-27T09:40:00.000Z', input_summary: { arguments: {} },
        },
        {
          tool_execution_id: 'te-2', user_id: 'u1', user_name: 'Ana Silva', ai_api_key_id: 'k2', key_label: 'Claude',
          key_kind: 'oauth', oauth_client_name: 'Claude', oauth_redirect_host: 'claude.ai', capability_name: 'search_all',
          result: 'refused', reason: 'invalid_input', error_message: cause, duration_ms: 0,
          tool_created_at: '2026-10-27T09:39:00.000Z',
          input_summary: {
            arguments: {
              query: 'Sage', password: '[REDACTED]', entity_types: ['application', 'contract'], filters: { status: 'active' },
            },
          },
        },
        {
          tool_execution_id: 'te-3', user_id: 'u1', user_name: 'Ana Silva', ai_api_key_id: 'k1', key_label: 'Laptop',
          key_kind: 'api_key', oauth_client_name: null, oauth_redirect_host: null, capability_name: 'get_application_classification_catalog',
          result: 'completed', reason: null, error_message: null, duration_ms: 64,
          tool_created_at: '2026-10-27T09:38:00.000Z', input_summary: { argument_names: [] },
        },
      ],
      limit: 25,
      offset: 0,
      has_more: false,
      facets: {
        people: [{ id: 'u1', name: 'Ana Silva' }],
        keys: [
          { id: 'k1', label: 'Laptop', credential_kind: 'api_key', oauth_client_name: null, oauth_redirect_host: null, user_id: 'u1', revoked: false },
          { id: 'k2', label: 'Claude', credential_kind: 'oauth', oauth_client_name: 'Claude', oauth_redirect_host: 'claude.ai', user_id: 'u1', revoked: false },
          { id: 'k3', label: 'Claude', credential_kind: 'oauth', oauth_client_name: 'Claude', oauth_redirect_host: 'localhost', user_id: 'u1', revoked: true },
        ],
      },
    };
    renderPage();

    await openJournal();
    const rows = await screen.findAllByTestId('mcp-journal-row');
    expect(rows).toHaveLength(3);
    // R1: a line whose key and person are gone.
    expect(within(rows[0]).getByText('Deleted key')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Former user')).toBeInTheDocument();
    expect(within(rows[0]).queryByText('No key')).not.toBeInTheDocument();
    // R3: an unknown duration reads as a dash, a measured one in ms.
    expect(within(rows[0]).getByText('—')).toBeInTheDocument();
    expect(within(rows[1]).getByText('0 ms')).toBeInTheDocument();
    // A connection shows its client and host, as in the keys table.
    expect(rows[1]).toHaveTextContent('Claude · claude.ai');

    // R4: the arguments and the full cause, closed until the line is opened.
    expect(screen.queryByTestId('mcp-journal-details')).not.toBeInTheDocument();
    expect(rows[1]).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(rows[1]);
    const details = await screen.findByTestId('mcp-journal-details');
    expect(rows[1]).toHaveAttribute('aria-expanded', 'true');
    expect(within(details).getByText('query')).toBeInTheDocument();
    expect(within(details).getByText('Sage')).toBeInTheDocument();
    expect(within(details).getByText('password')).toBeInTheDocument();
    expect(within(details).getByText('Hidden')).toBeInTheDocument();
    expect(within(details).queryByText('[REDACTED]')).not.toBeInTheDocument();
    expect(within(details).getByText('entity_types').nextSibling).toHaveTextContent('application, contract');
    expect(within(details).getByText('status')).toBeInTheDocument();
    expect(within(details).getByText('active')).toBeInTheDocument();
    expect(within(details).getByText('Cause')).toBeInTheDocument();
    expect(within(details).getByText(cause)).toBeInTheDocument();
    expect(details).not.toHaveTextContent('{');
    fireEvent.click(rows[1]);
    await waitFor(() => expect(screen.queryByTestId('mcp-journal-details')).not.toBeInTheDocument());

    // From the keyboard; a call without arguments says so; a completed call shows no cause.
    fireEvent.keyDown(rows[0], { key: 'Enter' });
    expect(within(await screen.findByTestId('mcp-journal-details')).getByText('No arguments')).toBeInTheDocument();
    expect(within(screen.getByTestId('mcp-journal-details')).getByText('MCP API key has been revoked.')).toBeInTheDocument();
    fireEvent.keyDown(rows[0], { key: 'Enter' });
    fireEvent.click(rows[2]);
    const completed = await screen.findByTestId('mcp-journal-details');
    expect(within(completed).getByText('Not recorded')).toBeInTheDocument();
    expect(within(completed).queryByText('Cause')).not.toBeInTheDocument();

    // R2: the filter names connections by client and host, and marks a revoked one.
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Key or connection' }));
    expect(await screen.findByRole('option', { name: 'Laptop' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Claude · claude.ai' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Claude · localhost (revoked)' })).toBeInTheDocument();
    journalPage = EMPTY_JOURNAL;
  });

  it('opens a failed journal line on its arguments alone when its message is not given to the reader', async () => {
    journalPage = {
      items: [
        {
          tool_execution_id: 'te-1', user_id: 'u1', user_name: 'Ana Silva', ai_api_key_id: 'k1', key_label: 'Laptop',
          key_kind: 'api_key', oauth_client_name: null, oauth_redirect_host: null, capability_name: 'get_entity_detail',
          result: 'failed', reason: 'not_found', error_message: null, output_summary: null, duration_ms: 12,
          tool_created_at: '2026-10-27T09:40:00.000Z', input_summary: { arguments: { query: 'Sage' } },
        },
      ],
      limit: 25,
      offset: 0,
      has_more: false,
      facets: {
        people: [{ id: 'u1', name: 'Ana Silva' }],
        keys: [{ id: 'k1', label: 'Laptop', credential_kind: 'api_key', oauth_client_name: null, oauth_redirect_host: null, user_id: 'u1', revoked: false }],
      },
    };
    renderPage();

    await openJournal();
    // The line keeps how the call ended: the result and the coded reason.
    const [row] = await screen.findAllByTestId('mcp-journal-row');
    expect(row).toHaveTextContent('Failed · Record not found');
    fireEvent.click(row);
    const details = await screen.findByTestId('mcp-journal-details');
    expect(within(details).getByText('query')).toBeInTheDocument();
    expect(within(details).getByText('Sage')).toBeInTheDocument();
    expect(within(details).queryByText('Cause')).not.toBeInTheDocument();
    expect(details).not.toHaveTextContent(/null|undefined/);
    journalPage = EMPTY_JOURNAL;
  });

  it('creates a key in the shared dialog and refreshes the list of keys', async () => {
    const endpoint = `${window.location.origin}/api/ai/mcp`;
    const fakeKey = 'kanap_mcp_FAKE_TEST_KEY_0000';
    (api.post as any).mockResolvedValueOnce({ data: { key: fakeKey, record: { id: 'key-1' } } });
    renderPage();

    expect(await screen.findByDisplayValue(endpoint)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy address' })).toBeInTheDocument();
    const keyLoads = () => (api.get as any).mock.calls.filter(([url]: [string]) => url === '/ai/admin/keys').length;
    await waitFor(() => expect(keyLoads()).toBe(1));

    fireEvent.click(screen.getByRole('button', { name: 'Create key' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Label' }), { target: { value: 'Laptop' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));

    expect(await within(dialog).findByDisplayValue(fakeKey)).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue(
      `claude mcp add --transport http kanap ${endpoint} --header "Authorization: Bearer ${fakeKey}"`,
    )).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith('/ai/keys', { label: 'Laptop' });
    await waitFor(() => expect(keyLoads()).toBe(2));

    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByDisplayValue(fakeKey)).not.toBeInTheDocument();
  });

  it('offers Create key only to a person who may create one', async () => {
    authState.resources = ['ai_settings'];
    const { unmount } = renderPage();
    expect(await screen.findByText('No MCP keys or connections.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create key' })).not.toBeInTheDocument();
    unmount();

    // MCP off on the instance: no key can be created either.
    authState.resources = ['ai_settings', 'ai_mcp'];
    featuresState.aiMcp = false;
    renderPage();
    expect(await screen.findByText('No MCP keys or connections.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create key' })).not.toBeInTheDocument();
  });

  it('says under the selector that a model assigned to the assistant hides the included model', async () => {
    featuresState.builtinAiProvider = true;
    renderPage();
    expect(await screen.findByText(`${AGENT_NAME} does not use the ${PRODUCT_NAME} included model.`)).toBeInTheDocument();
  });

  it('says nothing of the included model on-premise', async () => {
    renderPage();
    await screen.findByText(`Model used by ${AGENT_NAME}`);
    expect(screen.queryByText(`${AGENT_NAME} does not use the ${PRODUCT_NAME} included model.`)).not.toBeInTheDocument();
  });
});

// The KANAP included model: its provider, where it processes data, and the
// administrator's confirmation, on the Provider card.
describe('AdminAiPage included model', () => {
  const US = { name: 'Anthropic', location: 'US', key: 'anthropic||Anthropic|US' };
  let settings: Record<string, any>;

  function baseSettings(overrides: Record<string, unknown>) {
    return {
      chat_enabled: false,
      mcp_enabled: false,
      chat_model_config_id: null,
      mcp_key_max_lifetime_days: null,
      conversation_retention_days: null,
      web_search_enabled: false,
      glpi_enabled: false,
      glpi_url: null,
      has_glpi_user_token: false,
      has_glpi_app_token: false,
      provider_secret_writable: true,
      provider_validation_errors: [],
      chat_ready: true,
      created_at: '2026-10-01T10:00:00.000Z',
      updated_at: '2026-10-01T10:00:00.000Z',
      ...overrides,
    };
  }

  function provider(overrides: Record<string, unknown>) {
    return {
      in_use: true,
      used_by_assistant: true,
      ...US,
      accepted: false,
      accepted_at: null,
      accepted_by_name: null,
      ...overrides,
    };
  }

  function apiError(code: string, identity: typeof US) {
    return Object.assign(new Error('Request failed'), {
      response: { status: 400, data: { code, message: 'refused', builtin_provider: identity } },
    });
  }

  let modelIsDefault = false;

  beforeEach(() => {
    vi.clearAllMocks();
    featuresState.builtinAiProvider = false;
    featuresState.aiMcp = true;
    featuresState.singleTenant = false;
    featuresState.refresh = vi.fn(async () => true);
    authState.resources = ['ai_settings', 'ai_mcp'];
    authState.readOnly = [];
    authState.globalAdmin = false;
    modelIsDefault = false;
    (api.get as any).mockImplementation((url: string) => {
      switch (url) {
        case '/ai/settings':
          return Promise.resolve({
            data: {
              instance_features: { ai_chat: true, ai_mcp: true, ai_settings: true, ai_web_search: false },
              settings,
              available_providers: [],
            },
          });
        case '/ai/settings/builtin-usage':
          return Promise.resolve({ data: { count: 4, limit: 200, reset_date: '2026-12-01T00:00:00.000Z' } });
        case '/ai/model-configs':
          return Promise.resolve({
            data: {
              model_configs: [{ id: 'model-1', name: 'Our model', status: 'active', is_default: modelIsDefault }],
              secret_writable: true,
            },
          });
        case '/ai/admin/keys':
          return Promise.resolve({ data: [] });
        case '/ai/admin/mcp-audit':
          return Promise.resolve({ data: EMPTY_JOURNAL });
        default:
          throw new Error(`Unexpected GET ${url}`);
      }
    });
    // The server answers with the whole settings, the body applied.
    (api.patch as any).mockImplementation(async (_url: string, body: Record<string, unknown>) => {
      settings = { ...settings, ...body };
      return { data: { settings } };
    });
  });

  it('shows nothing about it when everything runs on a model of the workspace', async () => {
    settings = baseSettings({ builtin_provider: provider({ in_use: false, used_by_assistant: false }) });
    renderPage();
    await screen.findByRole('heading', { name: 'Model' });
    expect(screen.queryByTestId('included-model-status')).not.toBeInTheDocument();
    expect(screen.queryByText('Needs confirmation')).not.toBeInTheDocument();
  });

  it('offers the confirmation when only agents fall back on it', async () => {
    settings = baseSettings({
      chat_enabled: true,
      chat_model_config_id: 'model-1',
      chat_ready: true,
      builtin_provider: provider({ used_by_assistant: false }),
    });
    renderPage();

    const status = await screen.findByTestId('included-model-status');
    expect(within(status).getByText('Needs confirmation')).toBeInTheDocument();
    expect(within(status).getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    // The assistant runs on its own model: its readiness shows as usual.
    expect(screen.getByText('Provider ready')).toBeInTheDocument();

    fireEvent.click(within(status).getByRole('button', { name: 'Confirm' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/ai/settings', { accept_builtin_provider_key: 'anthropic||Anthropic|US' }));
  });

  it('keeps the validation list of the assistant\'s own model while agents wait for the included model', async () => {
    settings = baseSettings({
      chat_enabled: true,
      chat_model_config_id: 'model-1',
      chat_ready: false,
      provider_validation_errors: ['API key is required.'],
      builtin_provider: provider({ used_by_assistant: false }),
    });
    renderPage();

    await screen.findByTestId('included-model-status');
    expect(within(screen.getByRole('list', { name: 'Current provider validation errors' })).getByText('API key is required.')).toBeInTheDocument();
    expect(screen.getByText('Provider incomplete')).toBeInTheDocument();
  });

  it('asks for a confirmation and sends the key shown', async () => {
    settings = baseSettings({
      chat_ready: false,
      provider_validation_errors: [`The ${PRODUCT_NAME} included model needs an administrator's confirmation in Administration > ${AGENT_NAME}.`],
      builtin_provider: provider({}),
    });
    renderPage();

    const status = await screen.findByTestId('included-model-status');
    expect(within(status).getByText(`${PRODUCT_NAME} included model: Anthropic (processing location: United States)`)).toBeInTheDocument();
    expect(within(status).getByText('Needs confirmation')).toBeInTheDocument();
    // The status line says it: no validation list and no "provider incomplete" chip on top.
    expect(screen.queryByRole('list', { name: 'Current provider validation errors' })).not.toBeInTheDocument();
    expect(screen.queryByText('Provider incomplete')).not.toBeInTheDocument();

    fireEvent.click(within(status).getByRole('button', { name: 'Confirm' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(`Use the ${PRODUCT_NAME} included model?`)).toBeInTheDocument();
    expect(within(dialog).getByText(/are sent to Anthropic\. Processing location: United States\./)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'AI models list' })).toHaveAttribute('href', '/admin/ai-models');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/ai/settings', { accept_builtin_provider_key: 'anthropic||Anthropic|US' }));
  });

  it('names who confirmed it and lets an administrator withdraw it', async () => {
    const acceptedAt = '2026-10-02T09:30:00.000Z';
    settings = baseSettings({
      chat_enabled: true,
      builtin_provider: provider({ accepted: true, accepted_at: acceptedAt, accepted_by_name: 'Ada Martin' }),
    });
    renderPage();

    const status = await screen.findByTestId('included-model-status');
    expect(within(status).getByText('Confirmed')).toBeInTheDocument();
    const date = formatShortInstantDate(acceptedAt, 'en');
    expect(within(status).getByText(`Confirmed by Ada Martin on ${date}`)).toBeInTheDocument();

    fireEvent.click(within(status).getByRole('button', { name: 'Withdraw' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('AI features that use the included model stop until an administrator confirms again.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/ai/settings', { accept_builtin_provider_key: null }));
  });

  it('gives the date alone when the administrator who confirmed it is no longer found', async () => {
    const acceptedAt = '2026-10-08T06:00:00.000Z';
    settings = baseSettings({
      chat_enabled: true,
      builtin_provider: provider({ accepted: true, accepted_at: acceptedAt, accepted_by_name: null }),
    });
    renderPage();

    const status = await screen.findByTestId('included-model-status');
    const date = formatShortInstantDate(acceptedAt, 'en');
    expect(within(status).getByText(`Confirmed on ${date}`)).toBeInTheDocument();
  });

  it('sends the confirmation alone, without the switches already saved on their own', async () => {
    settings = baseSettings({ chat_ready: false, builtin_provider: provider({}) });
    (api.patch as any).mockImplementation(async (_url: string, body: Record<string, unknown>) => {
      settings = {
        ...settings,
        ...('mcp_enabled' in body ? { mcp_enabled: body.mcp_enabled } : {}),
        ...('accept_builtin_provider_key' in body ? {
          chat_ready: true,
          builtin_provider: provider({ accepted: true, accepted_at: '2026-10-02T08:00:00.000Z', accepted_by_name: 'Ada Martin' }),
        } : {}),
        updated_at: '2026-10-02T08:00:00.000Z',
      };
      return { data: { settings } };
    });
    renderPage();

    const status = await screen.findByTestId('included-model-status');
    fireEvent.click(screen.getByLabelText('Enable MCP'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/ai/settings', { mcp_enabled: true }));

    fireEvent.click(within(status).getByRole('button', { name: 'Confirm' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await screen.findByText(/Confirmed by Ada Martin/);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.patch).toHaveBeenLastCalledWith('/ai/settings', { accept_builtin_provider_key: 'anthropic||Anthropic|US' });
    expect(screen.getByLabelText('Enable MCP')).toBeChecked();
    expect(screen.queryByRole('button', { name: 'Save settings' })).not.toBeInTheDocument();
  });

  it('asks for the confirmation before turning the assistant on, then sends both together', async () => {
    settings = baseSettings({ chat_ready: false, builtin_provider: provider({}) });
    (api.patch as any).mockImplementation(async () => {
      settings = { ...settings, chat_enabled: true, chat_ready: true, builtin_provider: provider({ accepted: true }) };
      return { data: { settings } };
    });
    renderPage();

    await screen.findByTestId('included-model-status');
    fireEvent.click(screen.getByLabelText('Enable chat'));

    // Nothing is sent before the confirmation; Cancel leaves the switch off.
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(`Use the ${PRODUCT_NAME} included model?`)).toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Enable chat')).not.toBeChecked();
    expect(api.patch).not.toHaveBeenCalled();

    // Escape as well.
    fireEvent.click(screen.getByLabelText('Enable chat'));
    dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Enable chat')).not.toBeChecked();
    expect(api.patch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText('Enable chat'));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm and turn on' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/ai/settings', {
      chat_enabled: true,
      accept_builtin_provider_key: 'anthropic||Anthropic|US',
    }));
    expect(api.patch).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByLabelText('Enable chat')).toBeChecked());
  });

  it('opens the confirmation when the server asks for it on turning the assistant on', async () => {
    // The page did not know the included model applied: the server says so and nothing was saved.
    settings = baseSettings({ chat_ready: false, builtin_provider: provider({ used_by_assistant: false }) });
    (api.patch as any)
      .mockRejectedValueOnce(apiError('BUILTIN_PROVIDER_CONFIRMATION_REQUIRED', US))
      .mockResolvedValueOnce({ data: { settings: baseSettings({ chat_enabled: true }) } });
    renderPage();

    await screen.findByTestId('included-model-status');
    fireEvent.click(screen.getByLabelText('Enable chat'));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/ai/settings', { chat_enabled: true }));
    const dialog = await screen.findByRole('dialog');
    expect(screen.getByLabelText('Enable chat')).not.toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm and turn on' }));
    await waitFor(() => expect(api.patch).toHaveBeenLastCalledWith('/ai/settings', {
      chat_enabled: true,
      accept_builtin_provider_key: 'anthropic||Anthropic|US',
    }));
  });

  it('reloads and shows the new provider when it changed meanwhile', async () => {
    settings = baseSettings({ builtin_provider: provider({}) });
    const EU = { name: 'Anthropic', location: 'EU', key: 'anthropic||Anthropic|EU' };
    (api.patch as any)
      .mockRejectedValueOnce(apiError('BUILTIN_PROVIDER_CHANGED', EU))
      .mockResolvedValueOnce({ data: { settings: baseSettings({}) } });
    renderPage();

    const status = await screen.findByTestId('included-model-status');
    fireEvent.click(within(status).getByRole('button', { name: 'Confirm' }));
    let dialog = await screen.findByRole('dialog');
    const settingsLoads = (api.get as any).mock.calls.filter(([url]: [string]) => url === '/ai/settings').length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await screen.findByText('The provider or its processing location changed. Review it and confirm again.');
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Processing location: European Union\./)).toBeInTheDocument();
    expect((api.get as any).mock.calls.filter(([url]: [string]) => url === '/ai/settings').length).toBeGreaterThan(settingsLoads);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(api.patch).toHaveBeenLastCalledWith('/ai/settings', { accept_builtin_provider_key: 'anthropic||Anthropic|EU' }));
  });

  const NOT_INCLUDED = `${AGENT_NAME} does not use the ${PRODUCT_NAME} included model.`;

  it('says nothing under the selector while the assistant runs on the included model, and says it once another model is chosen', async () => {
    featuresState.builtinAiProvider = true;
    settings = baseSettings({ builtin_provider: provider({ accepted: true }) });
    renderPage();

    const label = await screen.findByText(`Model used by ${AGENT_NAME}`);
    const selector = within(label.closest('.kanap-field-label')!.parentElement!.parentElement as HTMLElement).getByRole('combobox');
    await waitFor(() => expect(selector).toHaveTextContent(`${PRODUCT_NAME} included model`));
    expect(screen.queryByText(NOT_INCLUDED)).not.toBeInTheDocument();

    // The value on screen counts, as for the quota card.
    fireEvent.mouseDown(selector);
    fireEvent.click(await screen.findByRole('option', { name: 'Our model' }));
    expect(await screen.findByText(NOT_INCLUDED)).toBeInTheDocument();
  });

  it('puts the reminder about own keys in the help of the built-in usage, which the keyboard opens', async () => {
    featuresState.builtinAiProvider = true;
    settings = baseSettings({ builtin_provider: provider({ accepted: true }) });
    renderPage();
    const text = 'Built-in usage is shared by chat and agents for this workspace. Use your own API keys for unlimited usage.';
    const hint = await screen.findByRole('img', { name: text });
    expect(hint).toHaveAttribute('tabindex', '0');
    expect(screen.getByText(/Resets on/)).not.toHaveTextContent('Use your own API keys');
    // Reached with Tab: the tooltip opens on a keyboard focus.
    fireEvent.keyDown(document.body, { key: 'Tab' });
    act(() => { hint.focus(); });
    expect(await screen.findByRole('tooltip')).toHaveTextContent(text);
  });

  it('says it when the default model of the workspace serves the assistant', async () => {
    featuresState.builtinAiProvider = true;
    modelIsDefault = true;
    settings = baseSettings({ builtin_provider: provider({ in_use: false, used_by_assistant: false }) });
    renderPage();
    expect(await screen.findByText('Default model (Our model)')).toBeInTheDocument();
    expect(screen.getByText(NOT_INCLUDED)).toBeInTheDocument();
  });
});

// Each field saves on its own: one field per request, the server's refusal under it.
describe('AdminAiPage autosave', () => {
  let settings: Record<string, any>;
  let installation: Record<string, any>;

  const STORED = {
    chat_enabled: true,
    mcp_enabled: true,
    chat_model_config_id: null,
    mcp_key_max_lifetime_days: 30,
    conversation_retention_days: 14,
    web_search_enabled: false,
    glpi_enabled: false,
    glpi_url: null,
    has_glpi_user_token: false,
    has_glpi_app_token: false,
    provider_secret_writable: true,
    // The model of the assistant lost its key: the server refuses only turning the assistant on or a new model.
    provider_validation_errors: ['API key is required.'],
    chat_ready: false,
    created_at: '2026-10-01T10:00:00.000Z',
    updated_at: '2026-10-01T10:00:00.000Z',
  };

  // As `GET admin/installation/ai` answers: numbers as numbers, the bounds of each setting.
  function installationState(overrides: Record<string, any> = {}) {
    return {
      encryption_available: true,
      settings: {
        web_search_api_key: { has_value: false, stored_unreadable: false, source: 'default', locked: false, file_unreadable: false },
        chat_max_tokens: { value: 16384, default: 16384, source: 'default', locked: false, file_unreadable: false, min: 1024, max: 128000 },
        ticket_max_images: { value: 5, default: 5, source: 'default', locked: false, file_unreadable: false, min: 1, max: 10 },
        ticket_max_image_bytes: { value: 20971520, default: 20971520, source: 'default', locked: false, file_unreadable: false, min: 1048576, max: 52428800 },
        ...overrides,
      },
    };
  }

  let webSearchReady = false;

  beforeEach(() => {
    vi.clearAllMocks();
    featuresState.builtinAiProvider = false;
    featuresState.aiMcp = true;
    featuresState.singleTenant = false;
    featuresState.refresh = vi.fn(async () => true);
    authState.resources = ['ai_settings', 'ai_mcp'];
    authState.readOnly = [];
    authState.globalAdmin = false;
    webSearchReady = false;
    settings = { ...STORED };
    installation = installationState();
    (api.get as any).mockImplementation((url: string) => {
      switch (url) {
        case '/ai/settings':
          return Promise.resolve({
            data: {
              instance_features: { ai_chat: true, ai_mcp: true, ai_settings: true, ai_web_search: webSearchReady },
              settings,
              available_providers: [],
              // As `GET /ai/settings` answers them (ai-limit-bounds.ts).
              day_bounds: { min: 1, max: 3650 },
            },
          });
        case '/ai/model-configs':
          return Promise.resolve({ data: { model_configs: [{ id: 'model-1', name: 'Our model', status: 'active', is_default: false }], secret_writable: true } });
        case '/ai/admin/keys':
          return Promise.resolve({ data: adminKeys });
        case '/ai/admin/mcp-audit':
          return Promise.resolve({ data: EMPTY_JOURNAL });
        case '/admin/installation/ai':
          return Promise.resolve({ data: installation });
        default:
          throw new Error(`Unexpected GET ${url}`);
      }
    });
    (api.patch as any).mockImplementation(async (url: string, body: Record<string, unknown>) => {
      if (url === '/ai/settings') {
        settings = { ...settings, ...body };
        return { data: { settings } };
      }
      if (url === '/admin/installation/ai') {
        const next = { ...installation.settings };
        for (const [key, value] of Object.entries(body)) {
          next[key] = key === 'web_search_api_key'
            ? { ...next[key], has_value: value !== null, source: value === null ? 'default' : 'database' }
            : { ...next[key], value: value ?? next[key].default, source: value === null ? 'default' : 'database' };
        }
        installation = { ...installation, settings: next };
        return { data: installation };
      }
      throw new Error(`Unexpected PATCH ${url}`);
    });
  });

  const settingsBodies = () => (api.patch as any).mock.calls
    .filter(([url]: [string]) => url === '/ai/settings')
    .map(([, body]: [string, Record<string, unknown>]) => body);
  const installationCalls = () => (api.get as any).mock.calls.filter(([url]: [string]) => url.startsWith('/admin/installation'));

  function asOperatorOnSite() {
    featuresState.singleTenant = true;
    authState.globalAdmin = true;
  }

  /** Holds the PATCH requests `match` picks until their gate is opened. */
  function deferPatch(match: (url: string, body: Record<string, unknown>) => boolean) {
    const gates: Array<() => void> = [];
    const original = (api.patch as any).getMockImplementation();
    (api.patch as any).mockImplementation(async (url: string, body: Record<string, unknown>) => {
      if (match(url, body)) await new Promise<void>((resolve) => gates.push(resolve));
      return original(url, body);
    });
    return gates;
  }
  const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

  it('sends the stored value again when it is typed back while another value is on its way', async () => {
    const gates = deferPatch((url, body) => url === '/ai/settings' && body.conversation_retention_days === 30);
    renderPage();
    const retention = await screen.findByRole('textbox', { name: 'Conversation retention (days)' });
    expect(retention).toHaveValue('14');
    fireEvent.focus(retention);
    fireEvent.change(retention, { target: { value: '30' } });
    fireEvent.blur(retention);
    await waitFor(() => expect(gates).toHaveLength(1));
    fireEvent.focus(retention);
    fireEvent.change(retention, { target: { value: '14' } });
    fireEvent.blur(retention);
    await act(async () => { gates[0](); });
    await waitFor(() => expect(settingsBodies()).toEqual([{ conversation_retention_days: 30 }, { conversation_retention_days: 14 }]));
    await waitFor(() => expect(settings.conversation_retention_days).toBe(14));
    expect(retention).toHaveValue('14');
  });

  it('sends the stored value typed back with the focus kept until the value on its way is answered', async () => {
    const gates = deferPatch((url, body) => url === '/ai/settings' && body.conversation_retention_days === 30);
    renderPage();
    const retention = await screen.findByRole('textbox', { name: 'Conversation retention (days)' });
    fireEvent.focus(retention);
    fireEvent.change(retention, { target: { value: '30' } });
    fireEvent.blur(retention);
    await waitFor(() => expect(gates).toHaveLength(1));
    fireEvent.focus(retention);
    fireEvent.change(retention, { target: { value: '14' } });
    await act(async () => { gates[0](); });
    await wait(50);
    fireEvent.blur(retention);
    await waitFor(() => expect(settings.conversation_retention_days).toBe(14));
    expect(settingsBodies()).toEqual([{ conversation_retention_days: 30 }, { conversation_retention_days: 14 }]);
    expect(retention).toHaveValue('14');
  });

  it('sends a limit emptied back to its default while a value is on its way', async () => {
    asOperatorOnSite();
    const gates = deferPatch((url, body) => url === '/admin/installation/ai' && body.chat_max_tokens === 2048);
    renderPage();
    const limits = await screen.findByRole('region', { name: 'Answers and ticket images' });
    const field = within(limits).getByRole('textbox', { name: `Maximum length of a ${AGENT_NAME} answer (tokens)` });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '2048' } });
    fireEvent.blur(field);
    await waitFor(() => expect(gates).toHaveLength(1));
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);
    await act(async () => { gates[0](); });
    const bodies = () => (api.patch as any).mock.calls
      .filter(([url]: [string]) => url === '/admin/installation/ai')
      .map(([, body]: [string, Record<string, unknown>]) => body);
    await waitFor(() => expect(bodies()).toEqual([{ chat_max_tokens: 2048 }, { chat_max_tokens: null }]));
    await waitFor(() => expect(installation.settings.chat_max_tokens.source).toBe('default'));
    expect(field).toHaveValue('');
  });

  it('says nothing is saved while the server asks for the included model confirmation, and comes back to rest on Cancel', async () => {
    settings = {
      ...STORED,
      chat_enabled: false,
      // The page does not know the included model applies to the assistant: the server says so.
      builtin_provider: {
        in_use: true, used_by_assistant: false, name: 'Anthropic', location: 'US', key: 'anthropic||Anthropic|US',
        accepted: false, accepted_at: null, accepted_by_name: null,
      },
    };
    (api.patch as any).mockRejectedValueOnce(Object.assign(new Error('Request failed'), {
      response: {
        status: 400,
        data: {
          code: 'BUILTIN_PROVIDER_CONFIRMATION_REQUIRED',
          message: 'refused',
          builtin_provider: { name: 'Anthropic', location: 'US', key: 'anthropic||Anthropic|US' },
        },
      },
    }));
    renderPage();
    await screen.findByRole('heading', { name: 'Model' });
    fireEvent.click(screen.getByLabelText('Enable chat'));
    const dialog = await screen.findByRole('dialog');
    await wait(50);
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
    expect(screen.queryByText('Not saved')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Enable chat')).not.toBeChecked();
  });

  it('keeps web search off after the key is saved until the server says it can run', async () => {
    asOperatorOnSite();
    let releaseSettings: (() => void) | null = null;
    const original = (api.get as any).getMockImplementation();
    (api.patch as any).mockImplementation(async (url: string, body: Record<string, unknown>) => {
      if (url === '/admin/installation/ai' && body.web_search_api_key) {
        installation = {
          ...installation,
          settings: { ...installation.settings, web_search_api_key: { ...installation.settings.web_search_api_key, has_value: true, source: 'database' } },
        };
        // The server's own state follows once its answer is sent.
        (api.get as any).mockImplementation(async (getUrl: string) => {
          if (getUrl === '/ai/settings') {
            await new Promise<void>((resolve) => { releaseSettings = resolve; });
            webSearchReady = true;
          }
          return original(getUrl);
        });
        return { data: installation };
      }
      throw new Error(`Unexpected PATCH ${url}`);
    });
    renderPage();
    const card = (await screen.findByRole('heading', { name: 'Web search key' })).closest('section') as HTMLElement;
    fireEvent.change(within(card).getByLabelText('Brave Search API key'), { target: { value: 'fake-key-for-tests' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(releaseSettings).not.toBeNull());
    expect(screen.getByLabelText('Web search')).toBeDisabled();
    await act(async () => { releaseSettings!(); });
    await waitFor(() => expect(screen.getByLabelText('Web search')).toBeEnabled());
  });

  it('sends each change alone, never turning the assistant on with another field', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Model' });
    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Enable MCP'));
    await waitFor(() => expect(settingsBodies()).toHaveLength(1));

    const retention = screen.getByRole('textbox', { name: 'Conversation retention (days)' });
    fireEvent.focus(retention);
    fireEvent.change(retention, { target: { value: '30' } });
    fireEvent.blur(retention);
    await waitFor(() => expect(settingsBodies()).toHaveLength(2));

    const lifetime = screen.getByRole('textbox', { name: 'Key max lifetime (days)' });
    expect(lifetime).toHaveAttribute('placeholder', 'Never');
    fireEvent.focus(lifetime);
    fireEvent.change(lifetime, { target: { value: '' } });
    fireEvent.blur(lifetime);
    await waitFor(() => expect(settingsBodies()).toHaveLength(3));

    const selector = within(screen.getByText(`Model used by ${AGENT_NAME}`).closest('.kanap-field-label')!.parentElement!.parentElement as HTMLElement).getByRole('combobox');
    fireEvent.mouseDown(selector);
    fireEvent.click(await screen.findByRole('option', { name: 'Our model' }));
    await waitFor(() => expect(settingsBodies()).toHaveLength(4));

    expect(settingsBodies()).toEqual([
      { mcp_enabled: false },
      { conversation_retention_days: 30 },
      { mcp_key_max_lifetime_days: null },
      { chat_model_config_id: 'model-1' },
    ]);
    expect(settingsBodies().some((body: Record<string, unknown>) => 'chat_enabled' in body)).toBe(false);
  });

  it('names each reason of an incomplete provider by its code, in the language of the screen', async () => {
    settings = { ...STORED, provider_validation_codes: ['api_key_required'] };
    renderPage();
    const causes = await screen.findByRole('list', { name: 'Current provider validation errors' });
    expect(within(causes).getByText('The model has no API key.')).toBeInTheDocument();
    expect(within(causes).queryByText('API key is required.')).not.toBeInTheDocument();
  });

  it('says nothing is sent for a number of days out of its bounds', async () => {
    renderPage();
    const retention = await screen.findByRole('textbox', { name: 'Conversation retention (days)' });
    fireEvent.focus(retention);
    fireEvent.change(retention, { target: { value: '0' } });
    fireEvent.blur(retention);
    expect(await screen.findByText('Enter a whole number from 1 to 3650.')).toBeInTheDocument();
    expect(retention).toHaveAttribute('aria-invalid', 'true');
    // Above the bound the server reads from the settings route: refused on screen too.
    const lifetime = screen.getByRole('textbox', { name: 'Key max lifetime (days)' });
    fireEvent.focus(lifetime);
    fireEvent.change(lifetime, { target: { value: '3000000000' } });
    fireEvent.blur(lifetime);
    expect(lifetime).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByText('Enter a whole number from 1 to 3650.')).toHaveLength(2);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(settingsBodies()).toEqual([]);
  });

  it('writes the server refusal of a number of days under its field', async () => {
    (api.patch as any).mockRejectedValue(Object.assign(new Error('Request failed'), {
      response: { status: 400, data: { code: 'AI_LIMIT_OUT_OF_RANGE', message: 'conversation_retention_days must be a whole number from 1 to 3650.', params: { min: 1, max: 3650 } } },
    }));
    renderPage();
    const retention = await screen.findByRole('textbox', { name: 'Conversation retention (days)' });
    fireEvent.focus(retention);
    fireEvent.change(retention, { target: { value: '30' } });
    fireEvent.blur(retention);
    expect(await screen.findByText('Enter a whole number from 1 to 3650.')).toBeInTheDocument();
  });

  it('names the retention section once and its field by its duration, with a full accessible name', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Conversation retention' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Retention' })).not.toBeInTheDocument();
    expect(screen.getByText('Duration (days)')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Conversation retention (days)' })).toHaveValue('14');
  });

  it('says what an empty number of days means', async () => {
    settings = { ...STORED, conversation_retention_days: null, mcp_key_max_lifetime_days: null };
    renderPage();
    expect(await screen.findByRole('textbox', { name: 'Conversation retention (days)' })).toHaveAttribute('placeholder', 'No limit');
    expect(screen.getByRole('textbox', { name: 'Key max lifetime (days)' })).toHaveAttribute('placeholder', 'Never');
  });

  it('shows the stored value again with the refusal under its field', async () => {
    (api.patch as any).mockImplementation(async (_url: string, body: Record<string, unknown>) => {
      if ('chat_model_config_id' in body) {
        throw Object.assign(new Error('Request failed'), { response: { status: 400, data: { message: 'The model of the assistant is incomplete.' } } });
      }
      settings = { ...settings, ...body };
      return { data: { settings } };
    });
    renderPage();

    const selector = within((await screen.findByText(`Model used by ${AGENT_NAME}`)).closest('.kanap-field-label')!.parentElement!.parentElement as HTMLElement).getByRole('combobox');
    fireEvent.mouseDown(selector);
    fireEvent.click(await screen.findByRole('option', { name: 'Our model' }));
    expect(await screen.findByText('The model of the assistant is incomplete.')).toBeInTheDocument();
    expect(selector).toHaveTextContent('No model configured');
    // The incomplete provider and its causes stay; the other fields still save.
    expect(screen.getByText('Provider incomplete')).toBeInTheDocument();
    expect(screen.getByText('API key is required.')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Enable MCP'));
    await waitFor(() => expect(api.patch).toHaveBeenLastCalledWith('/ai/settings', { mcp_enabled: false }));
    expect(screen.getByText('The model of the assistant is incomplete.')).toBeInTheDocument();
  });

  it('saves web search on its own when ticked, without a test', async () => {
    webSearchReady = true;
    renderPage();
    const web = await screen.findByLabelText('Web search');
    expect(web).toBeEnabled();
    fireEvent.click(web);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/ai/settings', { web_search_enabled: true }));
    expect(api.post).not.toHaveBeenCalled();
  });

  it('greys web search with its reason, and reads nothing of the installation, for everyone but its operator', async () => {
    // In the cloud, an Administrator of the workspace.
    authState.globalAdmin = true;
    const { unmount } = renderPage();
    const web = await screen.findByLabelText('Web search');
    expect(web).toBeDisabled();
    expect(screen.getByRole('img', { name: 'Web search is not available on this installation.' })).toBeInTheDocument();
    expect(screen.queryByText('Web search key')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Answers and ticket images' })).not.toBeInTheDocument();
    unmount();

    // On site, a person who is not an Administrator.
    featuresState.singleTenant = true;
    authState.globalAdmin = false;
    renderPage();
    await screen.findByLabelText('Web search');
    expect(screen.queryByText('Web search key')).not.toBeInTheDocument();
    expect(installationCalls()).toEqual([]);
  });

  it('shows the operator on site the web search key under its switch and the limits, marked installation', async () => {
    asOperatorOnSite();
    renderPage();

    const card = (await screen.findByRole('heading', { name: 'Web search key' })).closest('section') as HTMLElement;
    expect(within(card).getByText('installation')).toBeInTheDocument();
    const limits = screen.getByRole('region', { name: 'Answers and ticket images' });
    expect(within(limits).getByText('installation')).toBeInTheDocument();
    // Under the web search switch, in the features.
    expect(screen.getByRole('region', { name: 'Features' }).contains(card)).toBe(true);
    // An empty limit shows its default in grey.
    expect(within(limits).getByRole('textbox', { name: `Maximum length of a ${AGENT_NAME} answer (tokens)` })).toHaveAttribute('placeholder', '16384');
    expect(within(limits).getByRole('textbox', { name: 'Images analysed per ticket' })).toHaveValue('');
    expect(within(limits).getByRole('textbox', { name: 'Maximum size of a ticket image (MB)' })).toHaveAttribute('placeholder', '20');
  });

  it('saves a limit alone, refuses one out of its bounds, and goes back to the default when emptied', async () => {
    asOperatorOnSite();
    renderPage();
    const limits = await screen.findByRole('region', { name: 'Answers and ticket images' });
    const type = (name: string, value: string) => {
      const field = within(limits).getByRole('textbox', { name });
      fireEvent.focus(field);
      fireEvent.change(field, { target: { value } });
      fireEvent.blur(field);
      return field;
    };
    const installationBodies = () => (api.patch as any).mock.calls
      .filter(([url]: [string]) => url === '/admin/installation/ai')
      .map(([, body]: [string, Record<string, unknown>]) => body);

    type(`Maximum length of a ${AGENT_NAME} answer (tokens)`, '2048');
    await waitFor(() => expect(installationBodies()).toEqual([{ chat_max_tokens: 2048 }]));

    // 12 images is refused, never sent as 10.
    const images = type('Images analysed per ticket', '12');
    expect(await screen.findByText('Enter a whole number from 1 to 10.')).toBeInTheDocument();
    expect(images).toHaveAttribute('aria-invalid', 'true');
    type('Maximum size of a ticket image (MB)', '51');
    expect(await screen.findByText('Enter a whole number from 1 to 50.')).toBeInTheDocument();
    type('Maximum size of a ticket image (MB)', '3');
    await waitFor(() => expect(installationBodies()).toEqual([{ chat_max_tokens: 2048 }, { ticket_max_image_bytes: 3145728 }]));

    type(`Maximum length of a ${AGENT_NAME} answer (tokens)`, '');
    await waitFor(() => expect(installationBodies()).toHaveLength(3));
    expect(installationBodies()[2]).toEqual({ chat_max_tokens: null });
    expect(settingsBodies()).toEqual([]);
  });

  it('shows values set in the configuration file locked, one decimal for a size that is not whole, and says when one cannot be read', async () => {
    asOperatorOnSite();
    installation = installationState({
      web_search_api_key: { has_value: true, stored_unreadable: false, source: 'file', locked: true, file_unreadable: false },
      ticket_max_image_bytes: { value: 1572864, default: 20971520, source: 'file', locked: true, file_unreadable: false, min: 1048576, max: 52428800 },
      ticket_max_images: { value: 5, default: 5, source: 'default', locked: false, file_unreadable: true, min: 1, max: 10 },
    });
    // A key set in the file: the server says web search can run.
    webSearchReady = true;
    renderPage();
    const limits = await screen.findByRole('region', { name: 'Answers and ticket images' });
    const size = within(limits).getByRole('textbox', { name: 'Maximum size of a ticket image (MB)' });
    expect(size).toHaveValue('1.5');
    expect(size).toHaveAttribute('readonly');
    expect(within(limits).getByText('Set in the configuration file')).toBeInTheDocument();
    expect(within(limits).getByText('The value in the configuration file cannot be read and is ignored.')).toBeInTheDocument();

    const card = screen.getByRole('heading', { name: 'Web search key' }).closest('section') as HTMLElement;
    expect(within(card).getByText('Set in the configuration file')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /Replace/ })).not.toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Test' })).toBeEnabled();
    expect(screen.getByLabelText('Web search')).toBeEnabled();
  });

  it('tests a typed key, saves it, then turns web search on without a reload; Replace and an empty field remove it', async () => {
    asOperatorOnSite();
    (api.post as any).mockResolvedValue({ data: { ok: false, message: 'Brave Search API returned 401: unauthorized', latency_ms: 120 } });
    renderPage();
    const card = (await screen.findByRole('heading', { name: 'Web search key' })).closest('section') as HTMLElement;
    expect(screen.getByLabelText('Web search')).toBeDisabled();

    const field = within(card).getByLabelText('Brave Search API key');
    fireEvent.change(field, { target: { value: 'fake-key-for-tests' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Test' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/installation/ai/test-web-search', { web_search_api_key: 'fake-key-for-tests' }));
    expect(await within(card).findByText(/Brave Search refused the key or could not be reached\./)).toBeInTheDocument();

    const settingsLoads = () => (api.get as any).mock.calls.filter(([url]: [string]) => url === '/ai/settings').length;
    const loadsBefore = settingsLoads();
    // The server's next answers say web search can run.
    webSearchReady = true;
    fireEvent.click(within(card).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/admin/installation/ai', { web_search_api_key: 'fake-key-for-tests' }));
    await waitFor(() => expect(featuresState.refresh).toHaveBeenCalled());
    await waitFor(() => expect(settingsLoads()).toBeGreaterThan(loadsBefore));
    await waitFor(() => expect(screen.getByLabelText('Web search')).toBeEnabled());

    fireEvent.click(within(card).getByRole('button', { name: 'Replace Brave Search API key' }));
    fireEvent.click(within(card).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.patch).toHaveBeenLastCalledWith('/admin/installation/ai', { web_search_api_key: null }));
    expect(settingsBodies()).toEqual([]);
  });

  it('says a key cannot be stored without the encryption key', async () => {
    asOperatorOnSite();
    installation = { ...installationState(), encryption_available: false };
    renderPage();
    const card = (await screen.findByRole('heading', { name: 'Web search key' })).closest('section') as HTMLElement;
    expect(within(card).getByText(/API keys cannot be stored: the server has no encryption secret configured/)).toBeInTheDocument();
    fireEvent.change(within(card).getByLabelText('Brave Search API key'), { target: { value: 'fake-key-for-tests' } });
    expect(within(card).getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('offers no key creation while MCP is off, and keeps the keys listed and revocable', async () => {
    settings = { ...STORED, mcp_enabled: false };
    adminKeys = [{
      id: 'k1', label: 'Laptop', key_prefix: 'abcd1234', credential_kind: 'api_key', created_at: '2026-10-01T10:00:00.000Z',
      expires_at: null, last_used_at: null, revoked_at: null,
    }];
    renderPage();
    expect(await screen.findByText('MCP is turned off: no key can be created.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create key' })).not.toBeInTheDocument();
    expect(await screen.findByText('abcd1234')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revoke Laptop' })).toBeEnabled();
    adminKeys = [];
  });

  it('shows a reader no active switch and no revoke button', async () => {
    authState.readOnly = ['ai_settings'];
    adminKeys = [{
      id: 'k1', label: 'Laptop', key_prefix: 'abcd1234', credential_kind: 'api_key', created_at: '2026-10-01T10:00:00.000Z',
      expires_at: null, last_used_at: null, revoked_at: null,
    }];
    renderPage();
    expect(await screen.findByText('abcd1234')).toBeInTheDocument();
    for (const label of ['Enable chat', 'Enable MCP', 'Web search']) expect(screen.getByLabelText(label)).toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'Conversation retention (days)' })).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Revoke Laptop' })).not.toBeInTheDocument();
    adminKeys = [];
  });
});
