import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import api from '../../../api';
import { createAppTheme } from '../../../config/ThemeContext';
import '../../../i18n';
import TechnologyVersionSuggestionsDialog from './TechnologyVersionSuggestionsDialog';

vi.mock('../../../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

const LABELS = ['12.0', '11.0', '10.0', '9.0', '8.0', '7.0', '6.0', '5.5', '5.4', '2.5', '1.1', '1.0'];
const answer = (labels: string[]) => vi.mocked(api.get).mockResolvedValue({ data: { versions: labels.map((label) => ({ label })) } } as never);

function open() {
  const onClose = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <TechnologyVersionSuggestionsDialog technologyId="tech-1" onClose={onClose} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return { onClose, invalidate };
}

describe('TechnologyVersionSuggestionsDialog', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.post).mockReset().mockResolvedValue({ data: { added: [] } } as never);
  });

  it('lists the ten most recent versions, then the older ones, and adds the ticked ones in one request', async () => {
    answer(LABELS);
    const { onClose, invalidate } = open();
    await screen.findByLabelText('12.0');
    expect(api.get).toHaveBeenCalledWith('/technologies/tech-1/version-suggestions');
    expect(screen.getAllByRole('checkbox')).toHaveLength(10);
    expect(screen.getByRole('button', { name: 'Add (0)' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 older versions' }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(12);
    for (const label of ['1.0', '9.0', '8.0']) fireEvent.click(screen.getByLabelText(label));
    fireEvent.click(screen.getByLabelText('8.0'));
    fireEvent.click(screen.getByRole('button', { name: 'Add (2)' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(vi.mocked(api.post).mock.calls).toEqual([['/technologies/tech-1/versions/bulk', { labels: ['9.0', '1.0'] }]]);
    expect(invalidate).toHaveBeenCalled();
  });

  it('says that there is nothing to suggest, and Escape closes', async () => {
    answer([]);
    const { onClose } = open();
    await screen.findByText('The published vulnerabilities give no version to suggest.');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('reads again after a failure, and keeps what is ticked when the addition is refused', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error('down'));
    const { onClose } = open();
    await screen.findByText(/The versions could not be read\./);
    answer(['9.0']);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    fireEvent.click(await screen.findByLabelText('9.0'));
    vi.mocked(api.post).mockRejectedValueOnce(new Error());
    fireEvent.click(screen.getByRole('button', { name: 'Add (1)' }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText('9.0')).toBeChecked();
    expect(onClose).not.toHaveBeenCalled();
  });
});
