import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import { createAppTheme } from '../../../config/ThemeContext';
import TaskLogTimeDialog from './TaskLogTimeDialog';

vi.mock('../../../api', () => ({ default: { get: vi.fn(async () => ({ data: { items: [] } })), post: vi.fn(), patch: vi.fn() } }));
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ profile: { id: 'u-1' }, hasLevel: () => false }) }));

describe('TaskLogTimeDialog', () => {
  it('names the days box after the caption before it, not after the whole duration', () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ThemeProvider theme={createAppTheme('light')}>
          <TaskLogTimeDialog open onClose={() => undefined} taskId="t-1" onSuccess={() => undefined} />
        </ThemeProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByRole('textbox', { name: 'Days' })).toBeInTheDocument();
  });
});
