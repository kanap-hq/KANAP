import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AiWorkspacePage from './AiWorkspacePage';
import { aiConversationsApi } from '../../ai/aiApi';
import { handFileToAgent, takeHandedFile } from '../../ai/fileHandoff';
import type { AiMutationPreview, ChatConversation, ChatMessage } from '../../ai/aiTypes';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';

let featuresState = {
  config: {
    features: {
      billing: true,
      sso: true,
      email: true,
      aiChat: true,
      aiMcp: false,
      aiSettings: false,
      aiWebSearch: false,
    },
  },
};

let chatState = {
  messages: [] as ChatMessage[],
  previews: [] as any[],
  conversationUsage: null as { input_tokens: number; output_tokens: number } | null,
  lastRequestUsage: null as { input_tokens: number; output_tokens: number } | null,
  isStreaming: false,
  error: null as string | null,
  conversationId: null as string | null,
  sendMessage: vi.fn(async () => undefined),
  loadConversation: vi.fn(async () => undefined),
  newConversation: vi.fn(),
  cancelStream: vi.fn(),
  addPendingFiles: vi.fn(),
};
const setInputText = vi.hoisted(() => vi.fn());

vi.mock('../../config/FeaturesContext', () => ({
  useFeatures: () => featuresState,
}));

let capabilitiesState: { data: any } = { data: undefined };

vi.mock('../../ai/useAiCapabilities', () => ({
  useAiCapabilities: () => capabilitiesState,
}));

function chatCapabilities(reasons: string[], settingsAvailable = false) {
  return {
    instance_features: { ai_chat: true, ai_mcp: false, ai_settings: settingsAvailable, ai_web_search: false },
    surfaces: {
      chat: {
        feature_enabled: true,
        tenant_enabled: !reasons.includes('tenant_disabled'),
        permission_granted: true,
        provider_ready: !reasons.includes('builtin_not_accepted'),
        available: reasons.length === 0,
        reasons,
      },
      mcp: { feature_enabled: false, tenant_enabled: false, permission_granted: false, provider_ready: false, available: false, reasons: [] },
      settings: {
        feature_enabled: settingsAvailable,
        permission_granted: settingsAvailable,
        available: settingsAvailable,
        reasons: [],
      },
    },
    builtin_confirmation_needed: reasons.includes('builtin_not_accepted'),
  };
}

vi.mock('../../ai/useChat', () => ({
  MAX_PENDING_ATTACHMENTS: 5,
  useChat: () => chatState,
}));

vi.mock('../../components/onboarding/PlaidConsent', () => ({
  default: () => <div>consent box</div>,
}));

vi.mock('../../components/onboarding/useOnboarding', () => ({
  useOnboarding: () => ({ state: undefined }),
}));

vi.mock('../../components/PageHeader', () => ({
  default: ({ title }: { title: string }) => <div>{title}</div>,
}));

vi.mock('../../ai/components/ChatMessageList', () => ({
  default: () => <div data-testid="chat-message-list" />,
}));

vi.mock('../../ai/components/ArtifactPanel', () => ({
  default: ({ previews, open, selectedId }: { previews: AiMutationPreview[]; open: boolean; selectedId: string | null }) => (
    previews.length > 0 ? (
      <div data-testid="artifact-panel" data-open={String(open)} data-selected={selectedId ?? ''}>
        {previews.map((preview) => (
          <span key={preview.preview_id}>{preview.preview_id}</span>
        ))}
      </div>
    ) : null
  ),
}));

vi.mock('../../ai/components/ChatConversationList', () => ({
  default: ({ onSelect, onNew, onDelete, enabled }: any) => (
    <div data-testid="conversation-list" data-enabled={String(enabled)}>
      <button type="button" onClick={() => onNew()}>New chat</button>
      <button type="button" onClick={() => onSelect('conv-1')}>Select conversation</button>
      <button type="button" onClick={() => onDelete('conv-1')}>Delete conversation</button>
    </div>
  ),
}));

vi.mock('../../ai/components/ChatInput', () => ({
  default: React.forwardRef((_props: any, _ref) => {
    React.useImperativeHandle(_ref, () => ({ focus: () => undefined, setText: setInputText }));
    return (
      <button type="button" onClick={() => _props.onSend('hello from mock')} disabled={_props.disabled}>
        Send message
      </button>
    );
  }),
}));

vi.mock('../../ai/components/TokenUsageBar', () => ({
  default: ({ usage, lastRequestUsage }: any) => (
    <div data-testid="token-usage-bar">
      {usage.input_tokens}/{usage.output_tokens}/{lastRequestUsage?.input_tokens ?? 'none'}
    </div>
  ),
}));

vi.mock('../../ai/aiApi', () => ({
  aiConversationsApi: {
    remove: vi.fn(async () => undefined),
  },
}));

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: () => true }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    // Surface the interpolated name so the delete dialog can be read in the test.
    t: (key: string, options?: { name?: unknown }) => (
      typeof options?.name === 'string' ? `${key} ${options.name}` : key
    ),
    i18n: {
      language: 'en',
      resolvedLanguage: 'en',
    },
    ready: true,
  }),
}));

function pageTree(client: QueryClient) {
  return (
    <MemoryRouter>
      <ThemeProvider theme={createAppTheme('light')}>
        <QueryClientProvider client={client}>
          <KanapDialogProvider>
            <AiWorkspacePage />
          </KanapDialogProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

function renderPage(client: QueryClient) {
  return render(pageTree(client));
}

function createLocalStorageMock(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: vi.fn(() => store.clear()),
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    key: vi.fn((index: number) => Array.from(store.keys())[index] ?? null),
    removeItem: vi.fn((key: string) => { store.delete(key); }),
    setItem: vi.fn((key: string, value: string) => { store.set(key, String(value)); }),
  };
}

function makeMarkdownPreview(previewId: string, body: string): AiMutationPreview {
  return {
    preview_id: previewId,
    tool_name: 'create_document',
    status: 'pending',
    target: {
      entity_type: 'document',
      entity_id: null,
      ref: 'DOC-1',
      title: 'Document',
    },
    changes: {
      content: {
        label: 'Content',
        from: null,
        to: body,
        format: 'markdown',
      },
    },
    requires_confirmation: true,
    actions: ['approve', 'reject'],
    summary: 'Create document',
    error_message: null,
    conversation_id: 'conv-1',
    created_at: '2026-03-23T10:00:00.000Z',
    expires_at: null,
    approved_at: null,
    rejected_at: null,
    executed_at: null,
  };
}

describe('AiWorkspacePage', () => {
  beforeEach(() => {
    featuresState = {
      config: {
        features: {
          billing: true,
          sso: true,
          email: true,
          aiChat: true,
          aiMcp: false,
          aiSettings: false,
          aiWebSearch: false,
        },
      },
    };
    capabilitiesState = { data: chatCapabilities([]) };
    chatState = {
      messages: [],
      previews: [],
      conversationUsage: null,
      lastRequestUsage: null,
      isStreaming: false,
      error: null,
      conversationId: null,
      sendMessage: vi.fn(async () => undefined),
      loadConversation: vi.fn(async () => undefined),
      newConversation: vi.fn(),
      cancelStream: vi.fn(),
      addPendingFiles: vi.fn(),
    };
    const localStorageMock = createLocalStorageMock();
    vi.stubGlobal('localStorage', localStorageMock);
    Object.defineProperty(window, 'localStorage', {
      value: localStorageMock,
      writable: true,
      configurable: true,
    });
    vi.clearAllMocks();
  });

  it('shows the feature-gated hidden state when native chat is disabled', () => {
    featuresState = {
      config: {
        features: {
          billing: true,
          sso: true,
          email: true,
          aiChat: false,
          aiMcp: false,
          aiSettings: false,
          aiWebSearch: false,
        },
      },
    };

    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    renderPage(client);

    expect(screen.getByText('workspace.title')).toBeInTheDocument();
    expect(screen.getByText('workspace.messages.disabled')).toBeInTheDocument();
  });

  it('says Plaid is turned off and links an administrator of the assistant to Administration › Plaid', () => {
    capabilitiesState = { data: chatCapabilities(['tenant_disabled'], true) };
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    renderPage(client);

    expect(screen.getByText('workspace.messages.disabled')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'workspace.messages.tenantDisabledAdminLink' })).toHaveAttribute('href', '/admin/ai');
    expect(screen.queryByText('workspace.messages.tenantDisabledAskAdmin')).not.toBeInTheDocument();
    expect(screen.queryByText('Send message')).not.toBeInTheDocument();
  });

  it('says Plaid is turned off without a settings link when the person cannot administer the assistant', () => {
    capabilitiesState = { data: chatCapabilities(['tenant_disabled']) };
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    renderPage(client);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('workspace.messages.disabled');
    expect(alert).toHaveTextContent('workspace.messages.tenantDisabledAskAdmin');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText('Send message')).not.toBeInTheDocument();
  });

  it.each([
    [['builtin_not_accepted']],
    [['tenant_disabled', 'builtin_not_accepted']],
  ])('opens the chat with the acceptance box in place of the composer while the included model waits (%j)', (reasons) => {
    capabilitiesState = { data: chatCapabilities(reasons) };
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    renderPage(client);

    expect(screen.getByText('consent box')).toBeInTheDocument();
    expect(screen.getByText('workspace.empty.title')).toBeInTheDocument();
    expect(screen.queryByText('Send message')).not.toBeInTheDocument();
    // The server refuses the conversations until the acceptance: the list asks for none.
    expect(screen.getByTestId('conversation-list')).toHaveAttribute('data-enabled', 'false');
  });

  it('keeps the chat when the assistant is available', () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    renderPage(client);

    expect(screen.queryByText('consent box')).not.toBeInTheDocument();
    expect(screen.getByText('Send message')).toBeInTheDocument();
    expect(screen.getByTestId('conversation-list')).toHaveAttribute('data-enabled', 'true');
  });

  it('keeps the composer whole under the suggestions, which scroll on a low window', () => {
    renderPage(new QueryClient());
    const suggestions = screen.getByTestId('chat-welcome-suggestions');
    const composer = screen.getByText('Send message');
    expect(suggestions).toHaveStyle({ minHeight: '0', overflowY: 'auto' });
    expect(suggestions).not.toContainElement(composer);
    expect(suggestions.nextElementSibling).toContainElement(composer);
    expect(suggestions.nextElementSibling).toHaveStyle({ flexShrink: '0' });
  });

  it('attaches the file an import gave, with its request, once', () => {
    const file = new File(['Application'], 'Applications.csv', { type: 'text/csv' });
    handFileToAgent({ file, text: 'Import applications' });
    renderPage(new QueryClient());
    expect(chatState.addPendingFiles).toHaveBeenCalledTimes(1);
    expect(chatState.addPendingFiles).toHaveBeenCalledWith([file]);
    expect(setInputText).toHaveBeenCalledWith('Import applications');
    expect(takeHandedFile()).toBeNull();
  });

  it('keeps the file an import gave until the included model is accepted', () => {
    const file = new File(['Application'], 'Applications.csv', { type: 'text/csv' });
    capabilitiesState = { data: chatCapabilities(['tenant_disabled', 'builtin_not_accepted']) };
    handFileToAgent({ file, text: 'Import applications' });
    const { unmount } = renderPage(new QueryClient());
    expect(chatState.addPendingFiles).not.toHaveBeenCalled();
    unmount();
    capabilitiesState = { data: chatCapabilities([]) };
    renderPage(new QueryClient());
    expect(chatState.addPendingFiles).toHaveBeenCalledWith([file]);
    expect(setInputText).toHaveBeenCalledWith('Import applications');
  });

  it('forwards conversation selection and sends messages from the page controls', () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    renderPage(client);

    fireEvent.click(screen.getByText('Select conversation'));
    fireEvent.click(screen.getByText('Send message'));

    expect(chatState.loadConversation).toHaveBeenCalledWith('conv-1');
    expect(chatState.sendMessage).toHaveBeenCalledWith('hello from mock');
  });

  it('shows the token usage bar to an assistant administrator when conversation usage exists', () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    capabilitiesState = { data: chatCapabilities([], true) };
    chatState.messages = [{ id: 'msg-1', role: 'assistant', content: 'Hello' }];
    chatState.conversationUsage = { input_tokens: 12, output_tokens: 4 };
    chatState.lastRequestUsage = { input_tokens: 7, output_tokens: 2 };

    renderPage(client);

    expect(screen.getByTestId('token-usage-bar')).toHaveTextContent('12/4/7');
  });

  it('hides the token usage bar from a user without the AI administration right', () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    capabilitiesState = { data: chatCapabilities([]) };
    chatState.messages = [{ id: 'msg-1', role: 'assistant', content: 'Hello' }];
    chatState.conversationUsage = { input_tokens: 12, output_tokens: 4 };
    chatState.lastRequestUsage = { input_tokens: 7, output_tokens: 2 };

    renderPage(client);

    expect(screen.queryByTestId('token-usage-bar')).not.toBeInTheDocument();
  });

  it('hides the token usage bar when no conversation usage is available', () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    capabilitiesState = { data: chatCapabilities([], true) };
    chatState.messages = [{ id: 'msg-1', role: 'assistant', content: 'Hello' }];
    chatState.conversationUsage = null;
    chatState.lastRequestUsage = null;

    renderPage(client);

    expect(screen.queryByTestId('token-usage-bar')).not.toBeInTheDocument();
  });

  it('keeps short mutation previews out of the artifact panel', () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    chatState.messages = [{ id: 'msg-1', role: 'assistant', content: 'Preview ready' }];
    chatState.previews = [makeMarkdownPreview('short-preview', 'Short content update')];

    renderPage(client);

    expect(screen.queryByTestId('artifact-panel')).not.toBeInTheDocument();
  });

  it('auto-opens the artifact panel for referenced preview groups', async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    chatState.messages = [{
      id: 'msg-1',
      role: 'assistant',
      content: 'Preview ready',
      previewIds: ['long-preview'],
    }];
    chatState.previews = [
      makeMarkdownPreview('short-preview', 'Short content update'),
      makeMarkdownPreview('long-preview', 'Long content '.repeat(80)),
    ];

    renderPage(client);

    expect(screen.getByTestId('artifact-panel')).toHaveTextContent('long-preview');
    expect(screen.queryByText('short-preview')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('artifact-panel')).toHaveAttribute('data-open', 'true');
    });
  });

  it('switches the artifact panel to the latest preview group from tool results', async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });

    const previewOne = makeMarkdownPreview('preview-1', 'Task 1 comment');
    const previewTwo = makeMarkdownPreview('preview-2', 'Task 2 comment');
    const stalePreview = makeMarkdownPreview('preview-stale', 'Done task comment');

    chatState.messages = [{
      id: 'msg-1',
      role: 'assistant',
      content: 'Initial selection',
      previewIds: ['preview-1', 'preview-2', 'preview-stale'],
    }];
    chatState.previews = [previewOne, previewTwo, stalePreview];

    const view = renderPage(client);

    expect(screen.getByTestId('artifact-panel')).toHaveTextContent('preview-stale');

    chatState.messages = [
      chatState.messages[0],
      { id: 'msg-user-2', role: 'user', content: 'Exclude completed tasks' },
      {
        id: 'msg-2',
        role: 'assistant',
        content: 'Updated selection',
        toolResults: [{
          id: 'tool-1',
          name: 'prepare_mutation_plan',
          result: {
            previews: [previewOne, previewTwo],
            total: 2,
            created: 2,
            failed: 0,
            complete: true,
          },
        }],
      },
    ];

    view.rerender(pageTree(client));

    await waitFor(() => {
      expect(screen.getByTestId('artifact-panel')).toHaveTextContent('preview-1');
      expect(screen.getByTestId('artifact-panel')).toHaveTextContent('preview-2');
      expect(screen.getByTestId('artifact-panel')).not.toHaveTextContent('preview-stale');
    });
  });

  it('moves the artifact panel to the card that replaced an expired one', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const first = makeMarkdownPreview('mapping-1', 'First mapping '.repeat(80));
    const second = makeMarkdownPreview('mapping-2', 'Corrected mapping '.repeat(80));
    chatState.messages = [{ id: 'msg-1', role: 'assistant', content: 'Mapping ready', previewIds: ['mapping-1', 'mapping-2'] }];
    chatState.previews = [first, second];

    const view = renderPage(client);
    await waitFor(() => expect(screen.getByTestId('artifact-panel')).toHaveAttribute('data-selected', 'mapping-1'));

    // The answer ends: the chat reloads the cards, and the first one has expired.
    chatState.previews = [{ ...first, status: 'expired' }, second];
    view.rerender(pageTree(client));

    await waitFor(() => expect(screen.getByTestId('artifact-panel')).toHaveAttribute('data-selected', 'mapping-2'));
  });

  it('optimistically deletes the active conversation and clears it from the query cache', async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    const conversations: ChatConversation[] = [
      {
        id: 'conv-1',
        title: 'Active conversation',
        provider: 'openai',
        model: 'gpt-4o',
        created_at: '2026-03-23T10:00:00.000Z',
        updated_at: '2026-03-23T10:00:00.000Z',
      },
      {
        id: 'conv-2',
        title: 'Other conversation',
        provider: 'openai',
        model: 'gpt-4o',
        created_at: '2026-03-23T11:00:00.000Z',
        updated_at: '2026-03-23T11:00:00.000Z',
      },
    ];

    client.setQueryData(['ai-conversations'], conversations);
    chatState.conversationId = 'conv-1';

    renderPage(client);

    fireEvent.click(screen.getByText('Delete conversation'));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('conversationList.deleteConfirmTitle Active conversation');
    expect(dialog).toHaveTextContent('conversationList.deleteConfirmMessage');
    expect(aiConversationsApi.remove).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'conversationList.delete' }));

    await waitFor(() => {
      expect(chatState.newConversation).toHaveBeenCalledTimes(1);
      expect(aiConversationsApi.remove).toHaveBeenCalledWith('conv-1');
    });

    expect(client.getQueryData<ChatConversation[]>(['ai-conversations'])).toEqual([
      conversations[1],
    ]);
  });

  it('keeps the conversation when the delete confirmation is cancelled', async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    const conversations: ChatConversation[] = [
      {
        id: 'conv-1',
        title: 'Active conversation',
        provider: 'openai',
        model: 'gpt-4o',
        created_at: '2026-03-23T10:00:00.000Z',
        updated_at: '2026-03-23T10:00:00.000Z',
      },
      {
        id: 'conv-2',
        title: 'Other conversation',
        provider: 'openai',
        model: 'gpt-4o',
        created_at: '2026-03-23T11:00:00.000Z',
        updated_at: '2026-03-23T11:00:00.000Z',
      },
    ];

    client.setQueryData(['ai-conversations'], conversations);
    chatState.conversationId = 'conv-1';

    renderPage(client);

    fireEvent.click(screen.getByText('Delete conversation'));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.cancel' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(chatState.newConversation).not.toHaveBeenCalled();
    expect(aiConversationsApi.remove).not.toHaveBeenCalled();
    expect(client.getQueryData<ChatConversation[]>(['ai-conversations'])).toEqual(conversations);
  });

  it('names an untitled conversation with the untitled label in the delete dialog', async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    client.setQueryData(['ai-conversations'], [
      {
        id: 'conv-1',
        title: null,
        provider: 'openai',
        model: 'gpt-4o',
        created_at: '2026-03-23T10:00:00.000Z',
        updated_at: '2026-03-23T10:00:00.000Z',
      },
    ]);

    renderPage(client);

    fireEvent.click(screen.getByText('Delete conversation'));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('conversationList.deleteConfirmTitle conversationList.untitled');
    expect(dialog).toHaveTextContent('conversationList.deleteConfirmMessage');
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.cancel' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(aiConversationsApi.remove).not.toHaveBeenCalled();
  });

  it('names the delete dialog with the title shown in the conversation list', async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    client.setQueryData(['ai-conversations'], [
      {
        id: 'conv-1',
        title: 'Summarise [Formaggio Supremo SRL](/master-data/companies/5835dd12)',
        provider: 'openai',
        model: 'gpt-4o',
        created_at: '2026-03-23T10:00:00.000Z',
        updated_at: '2026-03-23T10:00:00.000Z',
      },
    ]);

    renderPage(client);

    fireEvent.click(screen.getByText('Delete conversation'));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('conversationList.deleteConfirmTitle Summarise Formaggio Supremo SRL');
    expect(dialog).not.toHaveTextContent('/master-data/companies/');
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.cancel' }));
    expect(aiConversationsApi.remove).not.toHaveBeenCalled();
  });

  it('cuts a long conversation title in the delete dialog', async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    client.setQueryData(['ai-conversations'], [
      {
        id: 'conv-1',
        title: 'Give me every budget line of 2026 by supplier and by account as a table sorted by amount.',
        provider: 'openai',
        model: 'gpt-4o',
        created_at: '2026-03-23T10:00:00.000Z',
        updated_at: '2026-03-23T10:00:00.000Z',
      },
    ]);

    renderPage(client);

    fireEvent.click(screen.getByText('Delete conversation'));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('conversationList.deleteConfirmTitle Give me every budget line of 2026 by supplier and by account…');
    expect(dialog).not.toHaveTextContent('sorted by amount');
    fireEvent.click(within(dialog).getByRole('button', { name: 'buttons.cancel' }));
  });
});
