import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AgentControlBar from './AgentControlBar';
import { createAppTheme } from '../../config/ThemeContext';
import i18n from '../../i18n';

let level = 'reader';
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: (resource: string, asked: string) => resource === 'ai_agents' && (asked === 'reader' || asked === level) }),
}));

const idle = { isPending: false, mutate: vi.fn() };
vi.mock('./agentRunState', () => ({
  RUN_MODES: ['off', 'manual', 'watching'],
  useAgentRunState: () => ({
    data: { error: null, message: null, pollMutation: idle, updateAgentStatusMutation: idle, createPauseMutation: idle, revokePauseMutation: idle },
    definition: { id: 'agent-1', name: 'Desk', status: 'enabled' },
    isSre: false, runMode: 'manual', isArchived: false, lifecycleKey: null, agentPause: null, tenantPause: null, activePause: null,
  }),
}));

function renderBar() {
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MemoryRouter><AgentControlBar agentKey="desk" onTest={vi.fn()} /></MemoryRouter>
    </ThemeProvider>,
  );
}

describe('AgentControlBar', () => {
  beforeEach(async () => { await i18n.changeLanguage('en'); });

  it.each([['reader', 0], ['contributor', 2]])('offers a %s the checks and tests the server accepts from them', (role, buttons) => {
    level = role as string;
    renderBar();
    expect(screen.queryAllByRole('button', { name: /Check now|Test on a ticket/ })).toHaveLength(buttons as number);
  });
});
