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
type Kad = { available: boolean; web_search: boolean };
const answer = (labels: string[], kad: Kad = { available: false, web_search: false }) => vi.mocked(api.get).mockImplementation(async (url: string) => (
  { data: url === '/ai/technology-versions' ? kad : { versions: labels.map((label) => ({ label })) } }) as never);
const askKad = { name: /^Complete with / };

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
    vi.mocked(api.get).mockRejectedValue(new Error('down'));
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

  it('puts the versions Kad finds in the same list, marked and with their source, and writes nothing before Add', async () => {
    answer(['9.0', '8.0'], { available: true, web_search: true });
    vi.mocked(api.post).mockResolvedValueOnce({ data: { web_search: true, versions: [{ label: '10.1', source_url: 'https://www.vendor.example/notes' }, { label: '8.5', source_url: null }] } } as never);
    open();
    fireEvent.click(await screen.findByRole('button', askKad));
    await screen.findByText(/searched the web\.$/);
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([expect.stringMatching(/^10\.1.+vendor\.example$/), '9.0', expect.stringMatching(/^8\.5.+/), '8.0']);
    expect(screen.getByRole('link', { name: 'vendor.example' })).toHaveAttribute('href', 'https://www.vendor.example/notes');
    expect(screen.getAllByRole('checkbox').every((box) => !(box as HTMLInputElement).checked)).toBe(true);
    expect(screen.queryByRole('button', askKad)).not.toBeInTheDocument();
    for (const label of ['8.0', '10.1']) fireEvent.click(screen.getByLabelText(label));
    fireEvent.click(screen.getByRole('button', { name: 'Add (2)' }));
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith('/technologies/tech-1/versions/bulk', { labels: ['10.1', '8.0'] }));
  });

  it('leads to Kad when nothing is cited, and says when he answered without the web', async () => {
    answer([], { available: true, web_search: false });
    vi.mocked(api.post).mockResolvedValueOnce({ data: { web_search: false, versions: [{ label: '3.0', source_url: null }] } } as never);
    open();
    await screen.findByText(/give no version to suggest\. .+ can look for some\./);
    fireEvent.click(screen.getByRole('button', askKad));
    await screen.findByText(/without searching the web\. Check these versions before you add them\./);
    expect(screen.getByLabelText('3.0')).not.toBeChecked();
  });

  it('says that Kad failed, lets the person ask again, then that he found nothing', async () => {
    answer(['9.0'], { available: true, web_search: true });
    vi.mocked(api.post).mockRejectedValueOnce({ response: { status: 502, data: { code: 'AI_NO_ANSWER', message: 'x' } } });
    open();
    fireEvent.click(await screen.findByRole('button', askKad));
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not answer\. Try again in a moment\./);
    vi.mocked(api.post).mockResolvedValueOnce({ data: { web_search: true, versions: [] } } as never);
    fireEvent.click(screen.getByRole('button', askKad));
    await screen.findByText(/No other version found\./);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('has no Kad button when the assistant is not available', async () => {
    answer(['9.0']);
    open();
    await screen.findByLabelText('9.0');
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/ai/technology-versions'));
    expect(screen.queryByRole('button', askKad)).not.toBeInTheDocument();
  });
});
