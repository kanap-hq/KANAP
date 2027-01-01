import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AgentWorkspacePage from './AgentWorkspacePage';
import { createAppTheme } from '../../config/ThemeContext';
import i18n from '../../i18n';
import { KanapDialogProvider } from '../../components/design';
import type { AiAgentControlAgentDefinition } from '../../ai/aiApi';

// An administrator can rename the agent from the header. A reader sees the same
// words as plain text. The rest of the workspace stays out of this file.

const harness = vi.hoisted(() => ({
  canAdmin: true,
  updateAgent: vi.fn(),
  previewAgentTargeting: vi.fn(),
  listKnowledgeLibraries: vi.fn(),
  getAgentTargetingOptions: vi.fn(async () => ({ options: [] as Array<{ value: string; label: string }> })),
  getSettings: vi.fn(async () => ({
    settings: { glpi_enabled: false, glpi_url: null as string | null, has_glpi_user_token: false },
  })),
  getAgentAutonomy: vi.fn(),
  listAssignableModels: vi.fn(async () => ({ model_configs: [] as Array<Record<string, unknown>> })),
  getHelpdeskEvaluationDaily: vi.fn(async () => ({ days: [] })),
  setAutonomyMutate: vi.fn(),
  // The agent of each mount of the control bar and of the approvals tab, in order.
  mounts: { controlBar: [] as string[], approvals: [] as string[] },
  webSearch: false,
  snapshot: (): Record<string, unknown> => ({}),
}));

vi.mock('../../config/FeaturesContext', async () => {
  const actual = await vi.importActual<typeof import('../../config/FeaturesContext')>('../../config/FeaturesContext');
  return {
    ...actual,
    useFeatures: () => {
      const features = actual.useFeatures();
      return { ...features, config: { ...features.config, features: { ...features.config.features, aiWebSearch: harness.webSearch } } };
    },
  };
});

vi.mock('../../tenant/TenantContext', () => ({ useTenant: () => ({ tenantSlug: 'acme' }) }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    hasLevel: (resource: string) => harness.canAdmin && (resource === 'ai_agents' || resource === 'ai_settings'),
  }),
}));

vi.mock('../../ai/aiApi', async () => {
  const actual = await vi.importActual<typeof import('../../ai/aiApi')>('../../ai/aiApi');
  return {
    ...actual,
    aiAgentControlApi: {
      ...actual.aiAgentControlApi,
      updateAgent: harness.updateAgent,
      previewAgentTargeting: harness.previewAgentTargeting,
      listKnowledgeLibraries: harness.listKnowledgeLibraries,
      getAgentTargetingOptions: harness.getAgentTargetingOptions,
      getAgentAutonomy: harness.getAgentAutonomy,
      getHelpdeskEvaluationDaily: harness.getHelpdeskEvaluationDaily,
    },
    aiAdminApi: {
      ...actual.aiAdminApi,
      getSettings: harness.getSettings,
    },
    aiModelConfigsApi: {
      ...actual.aiModelConfigsApi,
      listAssignable: harness.listAssignableModels,
    },
  };
});

vi.mock('./useAgentControlData', () => ({
  SHARED_CONTEXT_PROFILES_QUERY_KEY: ['ai-shared-context-profiles'],
  useAgentControlData: () => harness.snapshot(),
}));

// The control bar and the approvals tab hold dialogs that act on their agent: each mount is recorded.
vi.mock('../../components/agents/AgentControlBar', async () => {
  const { useState } = await import('react');
  return {
    default: function ControlBarMock({ agentKey }: { agentKey: string }) {
      useState(() => harness.mounts.controlBar.push(agentKey));
      return null;
    },
  };
});
vi.mock('./AgentsApprovalsPage', async () => {
  const { useState } = await import('react');
  return {
    default: function ApprovalsMock({ agentKey }: { agentKey: string }) {
      useState(() => harness.mounts.approvals.push(agentKey));
      return null;
    },
  };
});
vi.mock('../../components/agents/AgentStatusStrip', () => ({ default: () => null }));
vi.mock('./AgentsActivityPage', () => ({ default: () => null }));

const definition: AiAgentControlAgentDefinition = {
  id: 'agent-1',
  agent_key: 'payroll',
  name: 'Payroll agent',
  description: 'Drafts first replies',
  agent_type: 'helpdesk',
  status: 'enabled',
  environment: 'production',
  provider_bindings_json: null,
  allowed_capabilities_json: null,
  forbidden_capabilities_json: null,
  max_autonomy_level: 'A1',
  default_approval_requirement: 'approval',
  agent_priority: 100,
  trigger_policy_json: null,
  scope_policy_json: null,
  queue_policy_json: null,
  response_policy_json: null,
  evaluation_policy_json: null,
  persona_json: null,
  llm_model_config_id: null,
  config_version: 1,
  updated_by_user_id: null,
  metadata_json: null,
  created_at: null,
  updated_at: null,
};

let shownDefinition: AiAgentControlAgentDefinition = definition;
// Other agents of the space, listed after the one shown.
let otherDefinitions: AiAgentControlAgentDefinition[] = [];

harness.snapshot = () => ({
  queueQuery: {
    data: { definitions: [shownDefinition, ...otherDefinitions] },
    isLoading: false,
  },
  actionPool: [],
  ticketingProviderKey: null,
  error: null,
  message: null,
  setError: vi.fn(),
  setMessage: vi.fn(),
  invalidate: vi.fn(),
  setAutonomyMutation: { mutate: harness.setAutonomyMutate, isPending: false },
});

// The app's own move to another address, the page staying mounted (a link, the browser's back button).
let navigateTo: (to: string) => void = () => undefined;
function NavigateHandle() {
  navigateTo = useNavigate();
  return null;
}

function renderPage(path = '/agents/payroll') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        {/* Mounted once by the app around every page: the settings autosave asks through it before a page is left. */}
        <KanapDialogProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/agents/:agentKey" element={<AgentWorkspacePage />} />
            </Routes>
            <NavigateHandle />
          </MemoryRouter>
        </KanapDialogProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

describe('AgentWorkspacePage last tab used', () => {
  let store: Record<string, string>;
  beforeEach(async () => {
    shownDefinition = definition;
    harness.canAdmin = true;
    store = {};
    vi.stubGlobal('localStorage', { getItem: (key: string) => store[key] ?? null, setItem: (key: string, value: string) => { store[key] = value; } });
    await i18n.changeLanguage('en');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('opens on the tab clicked last, on the one the address names, and on Monitor for a tab out of reach', async () => {
    const { unmount } = renderPage();
    expect(await screen.findByRole('tab', { name: 'Monitor' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    const key = Object.keys(store).find((name) => name.endsWith(':agent'))!;
    expect(store[key]).toBe('settings');
    unmount();

    const second = renderPage();
    expect(await screen.findByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true');
    second.unmount();
    const named = renderPage('/agents/payroll?tab=performance');
    expect(await screen.findByRole('tab', { name: 'Performance & autonomy' })).toHaveAttribute('aria-selected', 'true');
    named.unmount();

    harness.canAdmin = false;
    renderPage();
    expect(await screen.findByRole('tab', { name: 'Monitor' })).toHaveAttribute('aria-selected', 'true');
    expect(store[key]).toBe('settings');
  });
});

describe('AgentWorkspacePage header', () => {
  beforeEach(async () => {
    shownDefinition = definition;
    harness.canAdmin = true;
    harness.updateAgent.mockReset();
    harness.updateAgent.mockResolvedValue({ agent_definition: definition, diff: {} });
    await i18n.changeLanguage('en');
  });

  it('offers the title as Edit title and saves it on Enter', async () => {
    renderPage();
    const title = screen.getByRole('button', { name: 'Edit title' });
    expect(title).toHaveTextContent('Payroll agent');
    expect(getComputedStyle(title).fontSize).toBe('20px');
    expect(getComputedStyle(title).fontWeight).toBe('500');
    const pencil = title.querySelector('.editable-title-cue');
    expect(pencil).not.toBeNull();
    expect(getComputedStyle(pencil as HTMLElement).display).toBe('none');

    title.focus();
    expect(getComputedStyle(pencil as HTMLElement).display).toBe('inline-block');
    expect(title).toHaveStyle({ backgroundColor: 'rgba(0, 0, 0, 0.04)' });

    fireEvent.keyDown(title, { key: 'Enter' });
    const input = screen.getByRole('textbox', { name: 'Edit title' });
    expect(input).toHaveValue('Payroll agent');
    fireEvent.change(input, { target: { value: '  Payroll renamed  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(harness.updateAgent).toHaveBeenCalledTimes(1);
    });
    expect(harness.updateAgent).toHaveBeenCalledWith('agent-1', { name: 'Payroll renamed' });
    expect(screen.getByRole('button', { name: 'Edit title' })).toHaveFocus();
  });

  it('saves the title when the field loses focus', async () => {
    renderPage();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit title' }), { key: 'Enter' });
    const input = screen.getByRole('textbox', { name: 'Edit title' });
    fireEvent.change(input, { target: { value: 'Payroll from blur' } });
    fireEvent.blur(input);

    await waitFor(() => {
      expect(harness.updateAgent).toHaveBeenCalledWith('agent-1', { name: 'Payroll from blur' });
    });
  });

  it('opens the description from the keyboard and saves it on blur', async () => {
    renderPage();
    const description = screen.getByRole('button', { name: 'Edit description' });
    expect(description).toHaveTextContent('Drafts first replies');
    fireEvent.keyDown(description, { key: ' ' });
    expect(screen.queryByRole('textbox', { name: 'Edit description' })).toBeNull();
    fireEvent.keyUp(description, { key: ' ' });
    const field = screen.getByRole('textbox', { name: 'Edit description' });
    expect(field).toHaveValue('Drafts first replies');
    fireEvent.change(field, { target: { value: '  Updated summary  ' } });
    fireEvent.blur(field);

    await waitFor(() => {
      expect(harness.updateAgent).toHaveBeenCalledWith('agent-1', { description: 'Updated summary' });
    });
  });

  it('shows the title and the description as plain text without admin rights', () => {
    harness.canAdmin = false;
    renderPage();
    expect(screen.queryByRole('button', { name: 'Edit title' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit description' })).not.toBeInTheDocument();
    expect(screen.getByText('Payroll agent')).toBeInTheDocument();
    expect(screen.getByText('Drafts first replies')).toBeInTheDocument();
    expect(document.querySelector('.editable-title-cue')).toBeNull();
    // The test of a ticket is refused to a reader: it is not offered.
    expect(screen.queryByRole('button', { name: 'Run test' })).not.toBeInTheDocument();
  });
});

// The page moves to another agent while something is being typed or confirmed on the first one
// (the browser's back button, a link): nothing typed or confirmed there is ever written on the second.
describe('AgentWorkspacePage moving to another agent', { timeout: 20000 }, () => {
  const billing: AiAgentControlAgentDefinition = {
    ...definition,
    id: 'agent-2',
    agent_key: 'billing',
    name: 'Billing agent',
    description: 'Answers billing questions',
  };
  const sentTo = (id: string) => harness.updateAgent.mock.calls.filter((call) => call[0] === id);
  const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });

  beforeEach(async () => {
    shownDefinition = definition;
    otherDefinitions = [billing];
    harness.canAdmin = true;
    harness.updateAgent.mockReset();
    harness.updateAgent.mockImplementation(async (id: string) => ({ agent_definition: id === billing.id ? billing : definition, diff: {} }));
    harness.setAutonomyMutate.mockReset();
    harness.mounts.controlBar = [];
    harness.mounts.approvals = [];
    await i18n.changeLanguage('en');
  });

  afterEach(() => {
    otherDefinitions = [];
  });

  it('never sends a title typed on one agent to the next one', async () => {
    renderPage();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit title' }), { key: 'Enter' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit title' }), { target: { value: 'Payroll renamed' } });
    await act(async () => { navigateTo('/agents/billing'); });
    // The field left afterwards, as a click elsewhere would.
    const left = screen.queryByRole('textbox', { name: 'Edit title' });
    if (left) fireEvent.blur(left);
    await settle();
    expect(sentTo(billing.id)).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Edit title' })).toHaveTextContent('Billing agent');
  });

  it('never sends a description typed on one agent to the next one', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Edit description' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit description' }), { target: { value: 'Payroll summary' } });
    await act(async () => { navigateTo('/agents/billing'); });
    const left = screen.queryByRole('textbox', { name: 'Edit description' });
    if (left) fireEvent.blur(left);
    await settle();
    expect(sentTo(billing.id)).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Edit description' })).toHaveTextContent('Answers billing questions');
  });

  it('sends a title saved just before the move to its own agent, and keeps its refusal off the next one', async () => {
    let refuse: (reason: unknown) => void = () => undefined;
    harness.updateAgent.mockImplementationOnce(() => new Promise((_resolve, reject) => { refuse = reject; }));
    renderPage();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Edit title' }), { key: 'Enter' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit title' }), { target: { value: 'Payroll renamed' } });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Edit title' }), { key: 'Enter' });
    await act(async () => { navigateTo('/agents/billing'); });
    await act(async () => {
      refuse(Object.assign(new Error('Bad Request'), {
        isAxiosError: true,
        response: { status: 400, data: { message: 'The server refused this name.' } },
      }));
    });
    await settle();
    expect(sentTo(definition.id)).toEqual([[definition.id, { name: 'Payroll renamed' }]]);
    expect(sentTo(billing.id)).toHaveLength(0);
    expect(screen.queryByText('The server refused this name.')).toBeNull();
  });

  it('never confirms on the next agent an automatic mode opened on the first one', async () => {
    harness.getAgentAutonomy.mockImplementation(async (id: string) => ({
      agent_definition: id === billing.id ? billing : definition,
      riskTiers: {},
      thresholds: { minimumDecided: 20, minimumAcceptanceRate: 0.8, minimumObservationDays: 7 },
      items: [{
        actionClass: 'internal_note',
        capabilityName: null,
        mode: 'ask_first',
        riskTier: 'low',
        acknowledgementRequired: false,
        eligible: true,
        reasons: [],
        progress: { decided: 30, required: 20, acceptanceRate: 0.9, requiredRate: 0.8, daysActive: 10, requiredDays: 7 },
        effectiveCeiling: null,
        demotion: null,
        policy: {},
      }],
    }));
    renderPage('/agents/payroll?tab=performance');
    fireEvent.click(await screen.findByRole('button', { name: 'Allow without asking' }, { timeout: 5000 }));
    expect(await screen.findByRole('button', { name: 'Enable automatic' })).toBeInTheDocument();
    await act(async () => { navigateTo('/agents/billing?tab=performance'); });
    await waitFor(() => {
      expect(harness.getAgentAutonomy).toHaveBeenCalledWith(billing.id);
    }, { timeout: 5000 });
    await settle();
    const confirm = screen.queryByRole('button', { name: 'Enable automatic' });
    if (confirm) fireEvent.click(confirm);
    await settle();
    expect(harness.setAutonomyMutate.mock.calls.filter((call) => call[0].id === billing.id)).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Enable automatic' })).toBeNull();
  });

  it('starts the test of a ticket afresh on the next agent', async () => {
    renderPage();
    fireEvent.change(screen.getByPlaceholderText('Ticket number (e.g. 64)'), { target: { value: '64' } });
    await act(async () => { navigateTo('/agents/billing'); });
    await screen.findByRole('button', { name: 'Edit title' });
    expect(screen.getByRole('button', { name: 'Edit title' })).toHaveTextContent('Billing agent');
    expect(screen.getByPlaceholderText('Ticket number (e.g. 64)')).toHaveValue('');
  });

  it('opens the control bar and the approvals afresh on the next agent, with their dialogs closed', async () => {
    renderPage('/agents/payroll?tab=approvals');
    await act(async () => { navigateTo('/agents/billing?tab=approvals'); });
    await settle();
    expect(harness.mounts.controlBar).toEqual(['payroll', 'billing']);
    expect(harness.mounts.approvals).toEqual(['payroll', 'billing']);
  });
});

// The knowledge base search of an agent: off on a new agent, with no library option shown.
// Turned on, the agent cites the chosen libraries (none chosen yet) or all of them.
describe('AgentWorkspacePage knowledge libraries', { timeout: 20000 }, () => {
  const LIBRARY_ID = '11111111-1111-4111-8111-111111111111';
  const REMOVED_TEXTS = [
    /cites no document/,
    /searches only these libraries/,
    /may also search the public web/,
    /answers from the model's own knowledge/,
  ];

  function withKnowledge(knowledge: Record<string, unknown> | null): AiAgentControlAgentDefinition {
    return {
      ...definition,
      scope_policy_json: knowledge ? { knowledge_sources: { knowledge, web: { enabled: false } } } : null,
    };
  }

  function expectNoRemovedText() {
    for (const text of REMOVED_TEXTS) expect(screen.queryByText(text)).not.toBeInTheDocument();
  }

  beforeEach(async () => {
    harness.canAdmin = true;
    harness.webSearch = true;
    harness.updateAgent.mockReset();
    harness.updateAgent.mockImplementation(async () => ({ agent_definition: shownDefinition, diff: {} }));
    harness.listKnowledgeLibraries.mockReset();
    harness.listKnowledgeLibraries.mockResolvedValue([{ id: LIBRARY_ID, name: 'Service desk docs', slug: null }]);
    await i18n.changeLanguage('en');
  });

  it('shows a new agent with the search off and no library option', async () => {
    shownDefinition = withKnowledge({ enabled: false, all_libraries: false, library_ids: [] });
    renderPage('/agents/payroll?tab=settings');
    expect(await screen.findByLabelText('Search the knowledge base', {}, { timeout: 5000 })).not.toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Chosen libraries' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'All libraries' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Select libraries')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Search the web')).toBeInTheDocument();
    expectNoRemovedText();
  });

  it('turns the search on with chosen libraries and an empty menu, and saves what it shows', async () => {
    shownDefinition = withKnowledge({ enabled: false, all_libraries: false, library_ids: [] });
    renderPage('/agents/payroll?tab=settings');
    fireEvent.click(await screen.findByLabelText('Search the knowledge base', {}, { timeout: 5000 }));
    expect(screen.getAllByRole('radio').filter((radio) => radio.closest('[aria-label="Libraries"]'))).toHaveLength(2);
    expect(screen.getByRole('radio', { name: 'Chosen libraries' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'All libraries' })).not.toBeChecked();
    expect(screen.queryByRole('radio', { name: 'No library' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Select libraries')).toHaveTextContent('Select libraries');
    expectNoRemovedText();
    await waitFor(() => {
      expect(harness.updateAgent).toHaveBeenLastCalledWith('agent-1', {
        knowledge_sources: {
          knowledge: { enabled: true, all_libraries: false, library_ids: [] },
          web: { enabled: false },
          internal_notes: 'used',
        },
      });
    }, { timeout: 3000 });
  });

  it('reads an agent saved with the search on and no library as chosen libraries, menu empty', async () => {
    shownDefinition = withKnowledge({ enabled: true, all_libraries: false, library_ids: [] });
    renderPage('/agents/payroll?tab=settings');
    expect(await screen.findByRole('radio', { name: 'Chosen libraries' }, { timeout: 5000 })).toBeChecked();
    expect(screen.getByLabelText('Select libraries')).toHaveTextContent('Select libraries');
    expectNoRemovedText();
  });

  it('keeps an agent saved with all libraries on all libraries', async () => {
    shownDefinition = withKnowledge({ enabled: true, all_libraries: true, library_ids: [] });
    renderPage('/agents/payroll?tab=settings');
    expect(await screen.findByRole('radio', { name: 'All libraries' }, { timeout: 5000 })).toBeChecked();
    expect(screen.getByLabelText('Search the knowledge base')).toBeChecked();
  });

  it('reads an agent saved without a library setting as searching all libraries', async () => {
    shownDefinition = withKnowledge(null);
    renderPage('/agents/payroll?tab=settings');
    expect(await screen.findByRole('radio', { name: 'All libraries' }, { timeout: 5000 })).toBeChecked();
    expect(screen.getByLabelText('Search the knowledge base')).toBeChecked();
  });

  it('saves chosen libraries, then all libraries', async () => {
    shownDefinition = withKnowledge({ enabled: true, all_libraries: false, library_ids: [] });
    renderPage('/agents/payroll?tab=settings');
    await screen.findByRole('radio', { name: 'Chosen libraries' }, { timeout: 5000 });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Select libraries' }));
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getAllByRole('option').map((option) => [option.textContent, option.getAttribute('aria-selected')])).toEqual([
      ['Service desk docs', 'false'],
    ]);
    fireEvent.click(within(listbox).getByRole('option', { name: 'Service desk docs' }));
    await waitFor(() => {
      expect(harness.updateAgent).toHaveBeenLastCalledWith('agent-1', {
        knowledge_sources: {
          knowledge: { enabled: true, all_libraries: false, library_ids: [LIBRARY_ID] },
          web: { enabled: false },
          internal_notes: 'used',
        },
      });
    }, { timeout: 3000 });

    fireEvent.keyDown(screen.getByRole('combobox', { name: i18n.t('common:selects.multiChoiceSearch') }), { key: 'Escape' });
    expect(screen.getByRole('combobox', { name: 'Select libraries' })).toHaveTextContent('Service desk docs');
    fireEvent.click(screen.getByRole('radio', { name: 'All libraries' }));
    await waitFor(() => {
      expect(harness.updateAgent).toHaveBeenLastCalledWith('agent-1', {
        knowledge_sources: {
          knowledge: { enabled: true, all_libraries: true, library_ids: [LIBRARY_ID] },
          web: { enabled: false },
          internal_notes: 'used',
        },
      });
    }, { timeout: 3000 });
  });

  it('keeps the chosen libraries through all libraries and back', async () => {
    shownDefinition = withKnowledge({ enabled: true, all_libraries: false, library_ids: [LIBRARY_ID] });
    renderPage('/agents/payroll?tab=settings');
    expect(await screen.findByRole('radio', { name: 'Chosen libraries' }, { timeout: 5000 })).toBeChecked();
    expect(await screen.findByText('Service desk docs')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'All libraries' }));
    expect(screen.queryByLabelText('Select libraries')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Chosen libraries' }));
    expect(screen.getByLabelText('Select libraries')).toHaveTextContent('Service desk docs');
    await waitFor(() => {
      expect(harness.updateAgent).toHaveBeenLastCalledWith('agent-1', {
        knowledge_sources: {
          knowledge: { enabled: true, all_libraries: false, library_ids: [LIBRARY_ID] },
          web: { enabled: false },
          internal_notes: 'used',
        },
      });
    }, { timeout: 3000 });
  });

  it('reads the libraries kept by an agent saved with all libraries when going back to chosen ones', async () => {
    shownDefinition = withKnowledge({ enabled: true, all_libraries: true, library_ids: [LIBRARY_ID] });
    renderPage('/agents/payroll?tab=settings');
    expect(await screen.findByRole('radio', { name: 'All libraries' }, { timeout: 5000 })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Chosen libraries' }));
    expect(await screen.findByText('Service desk docs')).toBeInTheDocument();
    expect(screen.getByLabelText('Select libraries')).toHaveTextContent('Service desk docs');
  });

  it('says why the web search is unavailable when the platform has none', async () => {
    harness.webSearch = false;
    shownDefinition = withKnowledge({ enabled: false, all_libraries: false, library_ids: [] });
    renderPage('/agents/payroll?tab=settings');
    expect(await screen.findByText('Web search is not available on this installation.', {}, { timeout: 5000 })).toBeInTheDocument();
  });
});

// A ticket agent uses the internal notes of a ticket, or ignores them. An agent saved without
// the setting uses them.
describe('AgentWorkspacePage internal notes', { timeout: 20000 }, () => {
  const USED_STATE = 'The agent uses them to decide and to brief the technician; its replies to the requester draw on the public messages only.';
  const IGNORED_STATE = 'The agent reads only the public messages of the ticket.';

  function withInternalNotes(internalNotes: string | undefined, agentType = 'helpdesk'): AiAgentControlAgentDefinition {
    return {
      ...definition,
      agent_type: agentType,
      scope_policy_json: {
        knowledge_sources: {
          knowledge: { enabled: true, all_libraries: true, library_ids: [] },
          web: { enabled: false },
          ...(internalNotes === undefined ? {} : { internal_notes: internalNotes }),
        },
      },
    };
  }

  beforeEach(async () => {
    harness.canAdmin = true;
    harness.updateAgent.mockReset();
    harness.updateAgent.mockImplementation(async () => ({ agent_definition: shownDefinition, diff: {} }));
    harness.listKnowledgeLibraries.mockReset();
    harness.listKnowledgeLibraries.mockResolvedValue([]);
    await i18n.changeLanguage('en');
  });

  it('shows an agent saved without the setting as using them', async () => {
    shownDefinition = withInternalNotes(undefined);
    renderPage('/agents/payroll?tab=settings');
    expect(await screen.findByLabelText('Used', {}, { timeout: 5000 })).toBeChecked();
    expect(screen.getByLabelText('Ignored')).not.toBeChecked();
    expect(screen.getByText('Internal notes of the ticket')).toBeInTheDocument();
    expect(screen.getByText(USED_STATE)).toBeInTheDocument();
  });

  it('saves ignored, then used', async () => {
    shownDefinition = withInternalNotes('used');
    renderPage('/agents/payroll?tab=settings');
    fireEvent.click(await screen.findByLabelText('Ignored', {}, { timeout: 5000 }));
    await waitFor(() => {
      expect(harness.updateAgent).toHaveBeenLastCalledWith('agent-1', {
        knowledge_sources: {
          knowledge: { enabled: true, all_libraries: true, library_ids: [] },
          web: { enabled: false },
          internal_notes: 'ignored',
        },
      });
    }, { timeout: 3000 });
    expect(screen.getByText(IGNORED_STATE)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Used'));
    await waitFor(() => {
      expect(harness.updateAgent).toHaveBeenLastCalledWith('agent-1', {
        knowledge_sources: expect.objectContaining({ internal_notes: 'used' }),
      });
    }, { timeout: 3000 });
  });

  it('shows the stored choice', async () => {
    shownDefinition = withInternalNotes('ignored');
    renderPage('/agents/payroll?tab=settings');
    expect(await screen.findByLabelText('Ignored', {}, { timeout: 5000 })).toBeChecked();
    expect(screen.getByText(IGNORED_STATE)).toBeInTheDocument();
  });

  it('keeps ignored when another setting of the page is saved', async () => {
    shownDefinition = {
      ...withInternalNotes('ignored'),
      provider_bindings_json: { ticketing: { provider_kind: 'ticketing', provider_key: 'glpi' } },
    };
    renderPage('/agents/payroll?tab=settings');
    expect(await screen.findByLabelText('Ignored', {}, { timeout: 5000 })).toBeChecked();
    let row: HTMLElement | null = screen.getByText('Tickets per check');
    while (row && !row.querySelector('input')) row = row.parentElement;
    fireEvent.change(row!.querySelector('input')!, { target: { value: '7' } });
    await waitFor(() => {
      expect(harness.updateAgent).toHaveBeenCalled();
    }, { timeout: 3000 });
    // The operating settings send the whole scope policy, the stored internal notes setting included.
    const [, payload] = harness.updateAgent.mock.lastCall!;
    expect(payload.scope_policy_json.knowledge_sources.internal_notes).toBe('ignored');
    expect(payload).not.toHaveProperty('knowledge_sources');
  });

  it('is not shown for a monitoring agent', async () => {
    shownDefinition = withInternalNotes(undefined, 'sre');
    renderPage('/agents/payroll?tab=settings');
    expect(await screen.findByLabelText('All libraries', {}, { timeout: 5000 })).toBeChecked();
    expect(screen.queryByText('Internal notes of the ticket')).not.toBeInTheDocument();
  });
});

// The mission and the instructions make a new version of the agent at each save: they are sent when
// the field is left (or the tab), never after a pause. The other fields keep their rhythm, and a
// refusal shows under the field changed, the stored value back on screen.
describe('AgentWorkspacePage mission', { timeout: 20000 }, () => {
  const PLACEHOLDER = 'e.g., draft a first response for new work';
  const refused = Object.assign(new Error('Bad Request'), {
    isAxiosError: true,
    response: { status: 400, data: { message: 'The server refused this value.' } },
  });

  function rowInput(label: string): HTMLInputElement {
    let row: HTMLElement | null = screen.getByText(label);
    while (row && !row.querySelector('input')) row = row.parentElement;
    return row!.querySelector('input')!;
  }

  beforeEach(async () => {
    shownDefinition = definition;
    otherDefinitions = [];
    harness.canAdmin = true;
    harness.updateAgent.mockReset();
    harness.updateAgent.mockImplementation(async () => ({ agent_definition: shownDefinition, diff: {} }));
    harness.listKnowledgeLibraries.mockReset();
    harness.listKnowledgeLibraries.mockResolvedValue([]);
    await i18n.changeLanguage('en');
  });

  const billing: AiAgentControlAgentDefinition = {
    ...definition,
    id: 'agent-2',
    agent_key: 'billing',
    name: 'Billing agent',
    provider_bindings_json: { ticketing: { provider_kind: 'ticketing', provider_key: 'glpi' } },
    persona_json: { mission: 'Answer billing questions' },
  };
  const sentTo = (id: string) => harness.updateAgent.mock.calls.filter((call) => call[0] === id);

  it('sends a mission typed on one agent to that agent only, when the page moves to another agent', async () => {
    otherDefinitions = [billing];
    harness.updateAgent.mockImplementation(async (id: string) => ({ agent_definition: id === billing.id ? billing : definition, diff: {} }));
    try {
      renderPage('/agents/payroll?tab=settings');
      const field = await screen.findByPlaceholderText(PLACEHOLDER, {}, { timeout: 5000 });
      fireEvent.focus(field);
      fireEvent.change(field, { target: { value: 'Draft payroll replies' } });
      await act(async () => { navigateTo('/agents/billing?tab=settings'); });
      const shown = await screen.findByDisplayValue('Answer billing questions', {}, { timeout: 5000 });
      expect(screen.queryByDisplayValue('Draft payroll replies')).toBeNull();
      fireEvent.blur(shown);
      fireEvent.click(screen.getByRole('tab', { name: 'Monitor' }));
      await waitFor(() => {
        expect(sentTo(definition.id)).toHaveLength(1);
      }, { timeout: 3000 });
      expect(sentTo(definition.id)[0][1].persona_json.mission).toBe('Draft payroll replies');
      expect(sentTo(billing.id)).toHaveLength(0);
    } finally {
      otherDefinitions = [];
    }
  });

  it('sends a targeting number typed on one agent to that agent only, when the page moves to another agent', async () => {
    shownDefinition = { ...definition, provider_bindings_json: billing.provider_bindings_json };
    otherDefinitions = [billing];
    harness.updateAgent.mockImplementation(async (id: string) => ({ agent_definition: id === billing.id ? billing : shownDefinition, diff: {} }));
    try {
      renderPage('/agents/payroll?tab=settings');
      await screen.findByText('Tickets per check', {}, { timeout: 5000 });
      fireEvent.change(rowInput('Tickets per check'), { target: { value: '7' } });
      await act(async () => { navigateTo('/agents/billing?tab=settings'); });
      await screen.findByDisplayValue('Answer billing questions', {}, { timeout: 5000 });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 900)); });
      fireEvent.click(screen.getByRole('tab', { name: 'Monitor' }));
      await waitFor(() => {
        expect(sentTo(shownDefinition.id)).toHaveLength(1);
      }, { timeout: 3000 });
      expect(sentTo(billing.id)).toHaveLength(0);
    } finally {
      otherDefinitions = [];
    }
  });

  it('sends nothing while the mission is typed, even after a pause, and sends it once when the field is left', async () => {
    renderPage('/agents/payroll?tab=settings');
    const field = await screen.findByPlaceholderText(PLACEHOLDER, {}, { timeout: 5000 });
    fireEvent.focus(field);
    for (const text of ['P', 'PR', 'PRO']) fireEvent.change(field, { target: { value: text } });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1200)); });
    expect(harness.updateAgent).not.toHaveBeenCalled();
    fireEvent.blur(field);
    await waitFor(() => {
      expect(harness.updateAgent).toHaveBeenCalledTimes(1);
    }, { timeout: 3000 });
    expect(harness.updateAgent.mock.lastCall![1].persona_json.mission).toBe('PRO');
  });

  it('says nothing while the mission waits, then Saving…, then Saved once the field is left', async () => {
    let answer: (value: unknown) => void = () => undefined;
    harness.updateAgent.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    renderPage('/agents/payroll?tab=settings');
    const field = await screen.findByPlaceholderText(PLACEHOLDER, {}, { timeout: 5000 });
    const section = screen.getByRole('region', { name: 'Objective' });
    const state = () => section.querySelector('[role="status"]')?.textContent;
    expect(state()).toBe('');
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'PRO' } });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 900)); });
    expect(harness.updateAgent).not.toHaveBeenCalled();
    // Nothing is sent while the text waits for the field's exit: the state says nothing.
    expect(state()).toBe('');
    fireEvent.blur(field);
    await waitFor(() => {
      expect(harness.updateAgent).toHaveBeenCalledTimes(1);
    }, { timeout: 3000 });
    // The send on its way says Saving…, and only then.
    expect(state()).toBe('Saving…');
    await act(async () => { answer({ agent_definition: definition, diff: {} }); });
    await waitFor(() => {
      expect(state()).toBe('Saved');
    }, { timeout: 3000 });
  });

  it('sends the instructions typed before the tab changes', async () => {
    renderPage('/agents/payroll?tab=settings');
    const field = await screen.findByPlaceholderText('e.g., Prefer internal notes when evidence is incomplete.', {}, { timeout: 5000 });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'Answer in two lines.' } });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 900)); });
    expect(harness.updateAgent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('tab', { name: 'Monitor' }));
    await waitFor(() => {
      expect(harness.updateAgent).toHaveBeenCalledTimes(1);
    }, { timeout: 3000 });
    expect(harness.updateAgent.mock.lastCall![1].persona_json.instructions).toContain('Answer in two lines.');
  });

  it('never sends a mission over its limit, and says so under the field', async () => {
    renderPage('/agents/payroll?tab=settings');
    const field = await screen.findByPlaceholderText(PLACEHOLDER, {}, { timeout: 5000 });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'x'.repeat(501) } });
    fireEvent.blur(field);
    expect(await screen.findByText(/Purpose is limited to 500 characters/)).toBeInTheDocument();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 900)); });
    expect(harness.updateAgent).not.toHaveBeenCalled();
  });

  it('shows a refusal under the field changed and puts the stored value back, without the page alert', async () => {
    harness.updateAgent.mockRejectedValueOnce(refused);
    shownDefinition = { ...definition, provider_bindings_json: { ticketing: { provider_kind: 'ticketing', provider_key: 'glpi' } } };
    renderPage('/agents/payroll?tab=settings');
    await screen.findByText('Tickets per check', {}, { timeout: 5000 });
    const input = rowInput('Tickets per check');
    const stored = input.value;
    fireEvent.change(input, { target: { value: '7' } });
    fireEvent.blur(input);
    expect(await screen.findByText('The server refused this value.')).toBeInTheDocument();
    expect(rowInput('Tickets per check').value).toBe(stored);
    expect(rowInput('Tickets per check').getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByRole('alert', { name: /Couldn't save/ })).toBeNull();
    // The section says Not saved while the refusal shows, and no longer once the field is changed again.
    const notSaved = () => screen.queryAllByRole('status').some((node) => node.textContent === 'Not saved');
    expect(notSaved()).toBe(true);
    fireEvent.change(rowInput('Tickets per check'), { target: { value: '8' } });
    fireEvent.blur(rowInput('Tickets per check'));
    await waitFor(() => expect(screen.queryByText('The server refused this value.')).toBeNull());
    await waitFor(() => expect(notSaved()).toBe(false));
  });
});

// Each section that saves on its own: a refusal shows under the field changed, and the section (that
// one only) says Not saved exactly while it shows.
describe('AgentWorkspacePage refusals by section', { timeout: 20000 }, () => {
  const REFUSED = 'The server refused this value.';
  const refused = Object.assign(new Error('Bad Request'), {
    isAxiosError: true,
    response: { status: 400, data: { message: REFUSED } },
  });
  const glpi = { ticketing: { provider_kind: 'ticketing', provider_key: 'glpi' } };
  const monitoring = { monitoring: { provider_kind: 'monitoring', provider_key: 'prtg' } };
  const helpdesk: AiAgentControlAgentDefinition = { ...definition, provider_bindings_json: glpi, allowed_capabilities_json: [{ name: 'ticketing.ticket.participant_context.get', max_autonomy_level: 'A1' }] };
  const sre: AiAgentControlAgentDefinition = { ...definition, agent_type: 'sre', provider_bindings_json: monitoring };
  const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

  function rowInput(label: string): HTMLInputElement {
    let row: HTMLElement | null = screen.getByText(label);
    while (row && !row.querySelector('input')) row = row.parentElement;
    return row!.querySelector('input')!;
  }
  const section = (name: string) => screen.getByRole('region', { name });
  const stateOf = (name: string) => section(name).querySelector('[role="status"]')?.textContent ?? '';
  const sectionsNotSaved = () => screen.getAllByRole('region')
    .filter((region) => region.querySelector('[role="status"]')?.textContent === 'Not saved')
    .map((region) => region.getAttribute('aria-labelledby') && document.getElementById(region.getAttribute('aria-labelledby')!)?.textContent);
  const typeNumber = (label: string, value: string) => {
    fireEvent.change(rowInput(label), { target: { value } });
    fireEvent.blur(rowInput(label));
  };
  // A preset replaces the filters shown, after a question when there are some.
  const applyPreset = (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }));
    const dialog = screen.queryByRole('dialog');
    if (dialog) fireEvent.click(within(dialog).getByRole('button', { name: 'Replace' }));
  };
  const chooseModel = async (name: string) => {
    fireEvent.mouseDown(within(section('Operating settings')).getAllByRole('combobox')[0]);
    fireEvent.click(await screen.findByRole('option', { name }));
  };

  beforeEach(async () => {
    otherDefinitions = [];
    harness.canAdmin = true;
    harness.webSearch = false;
    harness.updateAgent.mockReset();
    harness.updateAgent.mockImplementation(async () => ({ agent_definition: shownDefinition, diff: {} }));
    harness.listKnowledgeLibraries.mockReset();
    harness.listKnowledgeLibraries.mockResolvedValue([]);
    harness.getSettings.mockResolvedValue({ settings: { glpi_enabled: true, glpi_url: 'https://desk.example', has_glpi_user_token: true } });
    harness.getAgentTargetingOptions.mockResolvedValue({ options: [{ value: '1', label: 'New' }] });
    harness.listAssignableModels.mockResolvedValue({ model_configs: [{ id: 'model-1', name: 'Model one', status: 'active' }] });
    await i18n.changeLanguage('en');
  });
  afterEach(() => {
    harness.getSettings.mockResolvedValue({ settings: { glpi_enabled: false, glpi_url: null, has_glpi_user_token: false } });
    harness.getAgentTargetingOptions.mockResolvedValue({ options: [] });
    harness.listAssignableModels.mockResolvedValue({ model_configs: [] });
  });

  const cases: Array<{
    point: string;
    agent: AiAgentControlAgentDefinition;
    title: string;
    ready: () => Promise<unknown>;
    change: () => Promise<void> | void;
    changeAgain: () => Promise<void> | void;
    field: () => HTMLElement;
  }> = [
    {
      point: 'the mission',
      agent: helpdesk,
      title: 'Objective',
      ready: () => screen.findByPlaceholderText('e.g., draft a first response for new work', {}, { timeout: 5000 }),
      change: () => {
        const field = screen.getByPlaceholderText('e.g., draft a first response for new work');
        fireEvent.focus(field);
        fireEvent.change(field, { target: { value: 'Draft replies' } });
        fireEvent.blur(field);
      },
      changeAgain: () => {
        const field = screen.getByPlaceholderText('e.g., draft a first response for new work');
        fireEvent.focus(field);
        fireEvent.change(field, { target: { value: 'Draft first replies' } });
        fireEvent.blur(field);
      },
      field: () => screen.getByPlaceholderText('e.g., draft a first response for new work'),
    },
    {
      point: 'an operating number',
      agent: helpdesk,
      title: 'Operating settings',
      ready: () => screen.findByText('Tickets per check', {}, { timeout: 5000 }),
      change: () => typeNumber('Tickets per check', '7'),
      changeAgain: () => typeNumber('Tickets per check', '8'),
      field: () => rowInput('Tickets per check'),
    },
    {
      point: 'the ticket filters',
      agent: helpdesk,
      title: 'Targeting',
      ready: () => waitFor(() => expect(screen.getByRole('button', { name: 'New tickets' })).not.toBeDisabled(), { timeout: 5000 }),
      change: () => applyPreset('New tickets'),
      changeAgain: () => applyPreset('New tickets'),
      field: () => screen.getByRole('button', { name: 'New tickets' }),
    },
    {
      point: 'a monitoring number',
      agent: sre,
      title: 'Operating settings',
      ready: () => screen.findByText('Check every (minutes)', {}, { timeout: 5000 }),
      change: () => typeNumber('Check every (minutes)', '20'),
      changeAgain: () => typeNumber('Check every (minutes)', '25'),
      field: () => rowInput('Check every (minutes)'),
    },
    {
      point: 'the monitoring filters',
      agent: sre,
      title: 'Targeting',
      ready: () => screen.findByRole('button', { name: 'Unacknowledged down' }, { timeout: 5000 }),
      change: () => applyPreset('Unacknowledged down'),
      changeAgain: () => applyPreset('Unacknowledged down'),
      field: () => screen.getByRole('button', { name: 'Unacknowledged down' }),
    },
    {
      point: 'the model',
      agent: sre,
      title: 'Operating settings',
      ready: () => screen.findByText('Check every (minutes)', {}, { timeout: 5000 }),
      change: () => chooseModel('Model one'),
      changeAgain: () => chooseModel('Model one'),
      field: () => within(section('Operating settings')).getAllByRole('combobox')[0],
    },
    {
      point: 'the knowledge search',
      agent: helpdesk,
      title: 'Knowledge and web sources',
      ready: () => screen.findByLabelText('Search the knowledge base', {}, { timeout: 5000 }),
      change: () => { fireEvent.click(screen.getByLabelText('Search the knowledge base')); },
      changeAgain: () => { fireEvent.click(screen.getByLabelText('Search the knowledge base')); },
      field: () => screen.getByLabelText('Search the knowledge base'),
    },
    {
      point: 'a capability',
      agent: helpdesk,
      title: 'Capabilities',
      ready: () => screen.findByLabelText('Observers', {}, { timeout: 5000 }),
      change: () => { fireEvent.click(screen.getByLabelText('Observers')); },
      changeAgain: () => { fireEvent.click(screen.getByLabelText('Observers')); },
      field: () => screen.getByLabelText('Observers'),
    },
  ];

  it.each(cases)('shows the refusal of $point under it and says Not saved in its section only, until it is changed again', async ({ agent, title, ready, change, changeAgain, field }) => {
    shownDefinition = agent;
    renderPage('/agents/payroll?tab=settings');
    await ready();
    await wait(50);
    harness.updateAgent.mockRejectedValueOnce(refused);
    await change();
    const reason = await within(section(title)).findByText(REFUSED, {}, { timeout: 3000 });
    // Under the field changed: after it in its section.
    expect(field().compareDocumentPosition(reason) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('alert', { name: /Couldn't save/ })).toBeNull();
    expect(sectionsNotSaved()).toEqual([title]);
    await changeAgain();
    await waitFor(() => expect(screen.queryByText(REFUSED)).toBeNull(), { timeout: 3000 });
    await waitFor(() => expect(sectionsNotSaved()).toEqual([]), { timeout: 3000 });
  });

  it.each([
    { point: 'a number', change: () => typeNumber('Agent priority', '50'), field: () => rowInput('Agent priority') },
    { point: 'the model', change: () => chooseModel('Model one'), field: () => within(section('Operating settings')).getAllByRole('combobox')[0] },
  ])('opens More options again when a refusal comes for $point they hold, folded meanwhile', async ({ change, field }) => {
    shownDefinition = helpdesk;
    renderPage('/agents/payroll?tab=settings');
    await screen.findByText('Tickets per check', {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    await screen.findByText('Agent priority');
    let refuse: (failure: unknown) => void = () => undefined;
    harness.updateAgent.mockImplementationOnce(() => new Promise((_resolve, reject) => { refuse = reject; }));
    await change();
    await waitFor(() => expect(harness.updateAgent).toHaveBeenCalledTimes(1), { timeout: 3000 });
    fireEvent.click(screen.getByRole('button', { name: 'Hide extra options' }));
    await waitFor(() => expect(screen.queryByText('Agent priority')).toBeNull());
    await act(async () => { refuse(refused); });
    const reason = await within(section('Operating settings')).findByText(REFUSED, {}, { timeout: 3000 });
    expect(field().compareDocumentPosition(reason) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sectionsNotSaved()).toEqual(['Operating settings']);
    fireEvent.click(screen.getByRole('button', { name: 'Hide extra options' }));
  });

  it('leaves More options folded when a refusal comes for a field outside them', async () => {
    shownDefinition = helpdesk;
    renderPage('/agents/payroll?tab=settings');
    await screen.findByText('Tickets per check', {}, { timeout: 5000 });
    const hide = screen.queryByRole('button', { name: 'Hide extra options' });
    if (hide) fireEvent.click(hide);
    await waitFor(() => expect(screen.queryByText('Agent priority')).toBeNull());
    harness.updateAgent.mockRejectedValueOnce(refused);
    typeNumber('Tickets per check', '7');
    expect(await within(section('Operating settings')).findByText(REFUSED, {}, { timeout: 3000 })).toBeInTheDocument();
    await wait(400);
    expect(screen.queryByText('Agent priority')).toBeNull();
    expect(screen.getByRole('button', { name: 'More options' })).toBeInTheDocument();
    expect(stateOf('Operating settings')).toBe('Not saved');
  });

  it('does not say Not saved while More options hide the refused field, and says it again once they are open', async () => {
    shownDefinition = helpdesk;
    renderPage('/agents/payroll?tab=settings');
    await screen.findByText('Tickets per check', {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    await screen.findByText('Agent priority');
    harness.updateAgent.mockRejectedValueOnce(refused);
    typeNumber('Agent priority', '50');
    expect(await within(section('Operating settings')).findByText(REFUSED, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(stateOf('Operating settings')).toBe('Not saved');
    fireEvent.click(screen.getByRole('button', { name: 'Hide extra options' }));
    await waitFor(() => expect(screen.queryByText('Agent priority')).toBeNull());
    expect(stateOf('Operating settings')).not.toBe('Not saved');
    fireEvent.click(screen.getByRole('button', { name: 'More options' }));
    expect(await within(section('Operating settings')).findByText(REFUSED)).toBeInTheDocument();
    expect(stateOf('Operating settings')).toBe('Not saved');
    fireEvent.click(screen.getByRole('button', { name: 'Hide extra options' }));
  });
});

// A capability turned off is sent alone, without its actions, and stays off once saved.
describe('AgentWorkspacePage capabilities', { timeout: 20000 }, () => {
  const INTERNAL_NOTE = [
    { name: 'ticketing.ticket.internal_note.prepare', max_autonomy_level: 'A2' },
    { name: 'ticketing.ticket.internal_note.add_approved', max_autonomy_level: 'A3' },
  ];
  const PARTICIPANT = [
    { name: 'ticketing.ticket.participant_context.get', max_autonomy_level: 'A1' },
    { name: 'ticketing.ticket.participant_update.prepare', max_autonomy_level: 'A2' },
    { name: 'ticketing.ticket.participant_update.approved', max_autonomy_level: 'A3' },
  ];

  beforeEach(async () => {
    harness.canAdmin = true;
    shownDefinition = { ...definition, allowed_capabilities_json: [...INTERNAL_NOTE, ...PARTICIPANT] };
    harness.updateAgent.mockReset();
    harness.updateAgent.mockImplementation(async (_id: string, payload: Partial<AiAgentControlAgentDefinition>) => ({
      agent_definition: { ...shownDefinition, ...payload, config_version: 2 },
      diff: { allowed_capabilities_json: {}, config_version: {} },
    }));
    harness.listKnowledgeLibraries.mockReset();
    harness.listKnowledgeLibraries.mockResolvedValue([]);
    await i18n.changeLanguage('en');
  });

  it('sends Observers turned off once, without its actions, and keeps the box clear', async () => {
    renderPage('/agents/payroll?tab=settings');
    const observers = await screen.findByLabelText('Observers', {}, { timeout: 5000 });
    expect(observers).toBeChecked();
    fireEvent.click(observers);
    await waitFor(() => {
      expect(harness.updateAgent).toHaveBeenCalledTimes(1);
    }, { timeout: 3000 });
    expect(harness.updateAgent).toHaveBeenCalledWith('agent-1', { allowed_capabilities_json: INTERNAL_NOTE });
    expect(screen.getByLabelText('Observers')).not.toBeChecked();
    expect(screen.getByLabelText('Internal notes')).toBeChecked();
  });
});

// The ticket check of the targeting section runs for an agent in Manual mode as under automatic
// watching. A stopped agent asks nothing and says nothing; a real failure of the check keeps its message.
describe('AgentWorkspacePage targeting preview', { timeout: 20000 }, () => {
  const UNAVAILABLE = "Couldn't check matching tickets.";

  function helpdesk(watching: boolean): AiAgentControlAgentDefinition {
    return {
      ...definition,
      provider_bindings_json: { ticketing: { provider_kind: 'ticketing', provider_key: 'glpi' } },
      trigger_policy_json: { scheduled_poll: { enabled: watching } },
    };
  }

  beforeEach(async () => {
    harness.canAdmin = true;
    harness.updateAgent.mockReset();
    harness.updateAgent.mockImplementation(async () => ({ agent_definition: shownDefinition, diff: {} }));
    harness.previewAgentTargeting.mockReset();
    harness.listKnowledgeLibraries.mockReset();
    harness.listKnowledgeLibraries.mockResolvedValue([]);
    await i18n.changeLanguage('en');
  });

  it('shows how many tickets match in Manual mode, the watching off', async () => {
    harness.previewAgentTargeting.mockResolvedValue({ preview: { matchEstimate: 4, overlapEstimate: 0, capped: false } });
    shownDefinition = helpdesk(false);
    renderPage('/agents/payroll?tab=settings');
    await waitFor(() => {
      expect(harness.previewAgentTargeting).toHaveBeenCalled();
    }, { timeout: 5000 });
    expect(await screen.findByText(/4 tickets? match/)).toBeInTheDocument();
  });

  it('checks the tickets once the typing of a targeting number pauses, not at each key', async () => {
    harness.previewAgentTargeting.mockResolvedValue({ preview: { matchEstimate: 4, overlapEstimate: 0, capped: false } });
    shownDefinition = helpdesk(false);
    renderPage('/agents/payroll?tab=settings');
    await waitFor(() => {
      expect(harness.previewAgentTargeting).toHaveBeenCalledTimes(1);
    }, { timeout: 5000 });
    let row: HTMLElement | null = screen.getByText('Tickets per check');
    while (row && !row.querySelector('input')) row = row.parentElement;
    const input = row!.querySelector('input')!;
    vi.useFakeTimers();
    try {
      for (const value of ['7', '78', '789']) {
        fireEvent.change(input, { target: { value } });
        await act(async () => { vi.advanceTimersByTime(200); });
      }
      expect(harness.previewAgentTargeting).toHaveBeenCalledTimes(1);
      await act(async () => { vi.advanceTimersByTime(500); });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(harness.previewAgentTargeting).toHaveBeenCalledTimes(2);
      const scope = harness.previewAgentTargeting.mock.lastCall![1].scope_policy_json;
      expect(JSON.stringify(scope)).toContain('789');
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks nothing and shows nothing for a stopped agent', async () => {
    shownDefinition = { ...helpdesk(false), status: 'disabled' };
    renderPage('/agents/payroll?tab=settings');
    expect(await screen.findByText('Targeting', {}, { timeout: 5000 })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(harness.previewAgentTargeting).not.toHaveBeenCalled();
    expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();
  });

  it('shows how many tickets match when the watching is on', async () => {
    harness.previewAgentTargeting.mockResolvedValue({ preview: { matchEstimate: 3, overlapEstimate: 0, capped: false } });
    shownDefinition = helpdesk(true);
    renderPage('/agents/payroll?tab=settings');
    await waitFor(() => {
      expect(harness.previewAgentTargeting).toHaveBeenCalled();
    }, { timeout: 5000 });
    expect(await screen.findByText(/3 tickets? match/)).toBeInTheDocument();
  });

  it('keeps the error for a check that fails with the watching on', async () => {
    harness.previewAgentTargeting.mockRejectedValue(Object.assign(new Error('Network Error'), { isAxiosError: true }));
    shownDefinition = helpdesk(true);
    renderPage('/agents/payroll?tab=settings');
    expect(await screen.findByText(UNAVAILABLE, {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('does not ask for ticket values when the space has no ticket connection', async () => {
    harness.getAgentTargetingOptions.mockClear();
    harness.getSettings.mockClear();
    harness.getSettings.mockResolvedValue({
      settings: { glpi_enabled: false, glpi_url: null, has_glpi_user_token: false },
    });
    shownDefinition = {
      ...helpdesk(false),
      allowed_capabilities_json: [
        { name: 'ticketing.ticket.classification_context.get' },
        { name: 'ticketing.ticket.classification_update.prepare' },
        { name: 'ticketing.ticket.classification_update.approved' },
        { name: 'ticketing.ticket.routing_context.get' },
        { name: 'ticketing.ticket.assignment_update.prepare' },
        { name: 'ticketing.ticket.assignment_update.approved' },
      ],
    };
    renderPage('/agents/payroll?tab=settings');
    expect(await screen.findByText('Names you can use in the instructions', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(await screen.findByText('Nothing available.')).toBeInTheDocument();
    expect(screen.queryByText('The catalogue could not be loaded.')).toBeNull();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
    expect(harness.getAgentTargetingOptions).not.toHaveBeenCalled();
  });

  it('asks for ticket values when the space has a ticket connection', async () => {
    harness.getAgentTargetingOptions.mockClear();
    harness.getSettings.mockResolvedValue({
      settings: { glpi_enabled: true, glpi_url: 'https://glpi.example', has_glpi_user_token: true },
    });
    shownDefinition = helpdesk(false);
    renderPage('/agents/payroll?tab=settings');
    await waitFor(() => {
      expect(harness.getAgentTargetingOptions).toHaveBeenCalled();
    }, { timeout: 5000 });
  });
});
