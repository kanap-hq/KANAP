import '../../../i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../../api';
import { createAppTheme } from '../../../config/ThemeContext';
import TechnologyCatalogSuggestion from './TechnologyCatalogSuggestion';

vi.mock('../../../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const getMock = vi.mocked(api.get);
const postMock = vi.mocked(api.post);

function renderLine() {
  const onAttached = vi.fn(async () => undefined);
  const onError = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <QueryClientProvider client={client}>
        <TechnologyCatalogSuggestion technology={{ id: 'tech-1', name: 'vSphere', editor: null }} onAttached={onAttached} onError={onError} />
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return { onAttached, onError };
}

describe('TechnologyCatalogSuggestion', () => {
  beforeEach(() => {
    getMock.mockReset();
    postMock.mockReset();
  });

  it('proposes the entry and attaches it with one gesture', async () => {
    getMock.mockResolvedValue({ data: { suggestion: { key: 'vsphere', name: 'VMware vSphere', editor: 'Broadcom' } } } as any);
    postMock.mockResolvedValue({ data: { ok: true } } as any);
    const { onAttached } = renderLine();
    expect(await screen.findByText('This looks like VMware vSphere (Broadcom) in the catalog.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Attach' }));
    await waitFor(() => expect(onAttached).toHaveBeenCalled());
    expect(postMock).toHaveBeenCalledWith('/technologies/tech-1/catalog-link', expect.objectContaining({ catalog_key: 'vsphere' }));
  });

  it('shows nothing when the server proposes nothing', async () => {
    getMock.mockResolvedValue({ data: { suggestion: null } } as any);
    renderLine();
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/technologies/tech-1/catalog-suggestion'));
    expect(screen.queryByTestId('technology-catalog-suggestion')).toBeNull();
  });
});
