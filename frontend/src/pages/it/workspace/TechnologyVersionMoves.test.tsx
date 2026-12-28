import '../../../i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../../api';
import { createAppTheme } from '../../../config/ThemeContext';
import TechnologyVersionMoves from './TechnologyVersionMoves';

vi.mock('../../../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const getMock = vi.mocked(api.get);
const postMock = vi.mocked(api.post);

function renderMoves() {
  const onMoved = vi.fn(async () => undefined);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // What the other tabs hold: the servers and the applications of the technology.
  client.setQueryData(['technology-assets', 'tech-1'], []);
  client.setQueryData(['asset-technologies', 'asset-1'], []);
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <TechnologyVersionMoves technologyId="tech-1" versionKey="k" onMoved={onMoved} onError={vi.fn()} />
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return { onMoved, client };
}

const move = { from: { id: 'v-typed', label: '22.04' }, to: { id: 'v-lts', label: '22.04 LTS' }, servers: 3, applications: 1, applications_hidden: false };

describe('TechnologyVersionMoves', () => {
  beforeEach(() => {
    getMock.mockReset();
    postMock.mockReset();
  });

  it('says what is on the typed version and moves it on the button only', async () => {
    getMock.mockResolvedValue({ data: { moves: [move] } } as any);
    postMock.mockResolvedValue({ data: { ok: true } } as any);
    const { onMoved, client } = renderMoves();
    expect(await screen.findByText('On 22.04: 3 servers, 1 application. The catalog has 22.04 LTS.')).toBeTruthy();
    expect(postMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Move to 22.04 LTS' }));
    await waitFor(() => expect(onMoved).toHaveBeenCalled());
    expect(postMock).toHaveBeenCalledWith('/technologies/tech-1/version-moves', { from_version_id: 'v-typed', to_version_id: 'v-lts' });
    await waitFor(() => expect(client.getQueryState(['technology-assets', 'tech-1'])?.isInvalidated).toBe(true));
    expect(client.getQueryState(['asset-technologies', 'asset-1'])?.isInvalidated).toBe(true);
  });

  it('says that declarations out of reach stay', async () => {
    getMock.mockResolvedValue({ data: { moves: [{ ...move, servers: 1, applications: 0, applications_hidden: true }] } } as any);
    renderMoves();
    expect(await screen.findByText('On 22.04: 1 server. The catalog has 22.04 LTS. Applications you cannot read stay on 22.04.')).toBeTruthy();
  });

  it('shows nothing without a move', async () => {
    getMock.mockResolvedValue({ data: { moves: [] } } as any);
    renderMoves();
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/technologies/tech-1/version-moves'));
    expect(screen.queryByTestId('technology-version-moves')).toBeNull();
  });
});
