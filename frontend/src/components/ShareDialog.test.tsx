import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../config/ThemeContext';

vi.mock('react-i18next', () => {
  const t = (key: string, opts?: { name?: string }) => (opts?.name ? `${key} ${opts.name}` : key);
  const translation = { t, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});
vi.mock('../api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ profile: { id: 'me', first_name: 'Ada', last_name: 'Lovelace' } }) }));

import api from '../api';
import ShareDialog from './ShareDialog';

const apiGet = (api as unknown as { get: ReturnType<typeof vi.fn> }).get;

const PEOPLE = [
  { id: 'u-1', first_name: 'Hélène', last_name: 'Dupré', email: null, status: 'enabled' },
  { id: 'u-2', first_name: 'Henri', last_name: 'Martin', email: null, status: 'enabled' },
  { id: 'u-3', first_name: 'Marc', last_name: 'Zola', email: null, status: 'enabled' },
];
const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Every search waits until the test answers it, as on a slow server. */
let answers: Array<() => void>;
function serveSlowly(people = PEOPLE, hasMore = false) {
  apiGet.mockImplementation(async (url: string, config?: { params?: Record<string, unknown> }) => {
    if (url !== '/users/lookup') throw new Error(`unexpected ${url}`);
    await new Promise<void>((resolve) => { answers.push(resolve); });
    const q = fold(String(config?.params?.q ?? ''));
    return { data: { items: people.filter((p) => fold(`${p.first_name} ${p.last_name}`).includes(q)), has_more: hasMore } };
  });
}
const answerAll = async () => {
  await act(async () => {
    answers.splice(0).forEach((answer) => answer());
    await Promise.resolve();
  });
};

/** Opens the recipients list: its search field takes the focus. */
function openRecipients(): HTMLInputElement {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'labels.recipients' }));
  return screen.getByPlaceholderText('share.searchUsersOrEmail') as HTMLInputElement;
}

/** Closes the recipients list, back to the dialog once the list has gone. */
async function closeRecipients(input: HTMLInputElement) {
  fireEvent.keyDown(input, { key: 'Escape' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'share.sendEmail' })).toBeInTheDocument());
}

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider theme={createAppTheme('light')}>
        <ShareDialog open onClose={() => undefined} itemType="opex" itemId="item-1" itemName="Line" />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return openRecipients();
}

describe('ShareDialog recipients', () => {
  beforeEach(() => {
    answers = [];
    apiGet.mockReset();
  });

  it('the recipient field stays editable while the people search runs (a disabled field loses the focus and the text)', async () => {
    serveSlowly();
    const input = renderDialog();
    // The list opened: its first page is requested, and not answered yet.
    await waitFor(() => expect(answers.length).toBeGreaterThan(0));
    expect(input.disabled).toBe(false);

    // Keystroke by keystroke: during the pause in typing and while each request runs.
    for (const text of ['h', 'he', 'hen']) {
      fireEvent.change(input, { target: { value: text } });
      expect(input.disabled).toBe(false);
      expect(input).toHaveValue(text);
    }
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith('/users/lookup', expect.objectContaining({ params: { q: 'hen', limit: 30 } })));
    expect(input.disabled).toBe(false);
    expect(input).toHaveValue('hen');
    expect(document.activeElement).toBe(input);

    await answerAll();
    await answerAll();
    expect(await screen.findByRole('option', { name: 'Henri Martin' })).toBeInTheDocument();
    expect(input.disabled).toBe(false);
    expect(input).toHaveValue('hen');
  });

  it('while the next search runs, lists only the people that still match the text typed', async () => {
    serveSlowly();
    const input = renderDialog();
    fireEvent.change(input, { target: { value: 'he' } });
    await waitFor(() => expect(answers.length).toBeGreaterThan(0));
    await answerAll();
    await waitFor(() => expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Hélène Dupré', 'Henri Martin']));

    fireEvent.change(input, { target: { value: 'hel' } });
    // Henri no longer matches: never picked by Enter while the answer is on its way.
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Hélène Dupré']);
    await answerAll();
  });

  it('ends a page that does not hold every match with a hint to type more', async () => {
    serveSlowly(PEOPLE, true);
    renderDialog();
    await waitFor(() => expect(answers.length).toBeGreaterThan(0));
    await answerAll();
    expect(await screen.findByText('selects.moreResults')).toBeInTheDocument();
  });
});


describe('ShareDialog budget links', () => {
  it.each(['opex', 'capex'] as const)('shares %s by its native BL number', (itemType) => {
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><ThemeProvider theme={createAppTheme('light')}>
      <ShareDialog open onClose={() => undefined} itemType={itemType} itemId="uuid" itemName="Line" itemNumber={127} />
    </ThemeProvider></QueryClientProvider>);
    expect(screen.getByText(`${window.location.origin}/ops/budget/BL-127/overview`)).toBeInTheDocument();
    expect(screen.getByText('BL-127')).toBeInTheDocument();
  });

  it('sends a CAPEX line through the neutral route', async () => {
    const apiPost = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
    apiPost.mockResolvedValue({ data: { ok: true } });
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><ThemeProvider theme={createAppTheme('light')}>
      <ShareDialog open onClose={() => undefined} itemType="capex" itemId="line-1" itemName="Servers" itemNumber={127} />
    </ThemeProvider></QueryClientProvider>);
    const input = openRecipients();
    fireEvent.change(input, { target: { value: 'buyer@example.com' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await closeRecipients(input);
    fireEvent.click(await screen.findByRole('button', { name: 'share.sendEmail' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/budget-lines/line-1/share', expect.objectContaining({ recipient_emails: ['buyer@example.com'] })));
  });
});

describe('ShareDialog link', () => {
  // Without a tab in the address, the recipient would get the last tab they used.
  it.each([
    ['task', '/portfolio/tasks/X-1/overview'], ['project', '/portfolio/projects/X-1/summary'], ['request', '/portfolio/requests/X-1/summary'],
    ['asset', '/it/assets/X-1/overview'], ['application', '/it/applications/X-1/overview'], ['location', '/it/locations/X-1/overview'],
    ['connection', '/it/connections/X-1/overview'], ['interface', '/it/interfaces/X-1/overview'], ['document', '/knowledge/X-1'],
  ] as const)('names the default tab of a %s', (itemType, path) => {
    render(<QueryClientProvider client={new QueryClient()}><ThemeProvider theme={createAppTheme('light')}>
      <ShareDialog open onClose={() => undefined} itemType={itemType} itemId="uuid" itemName="Item" itemRef="X-1" />
    </ThemeProvider></QueryClientProvider>);
    expect(screen.getByText(`${window.location.origin}${path}`)).toBeInTheDocument();
  });
});

describe('ShareDialog contracts', () => {
  it('links the contract overview and sends through the contract route', async () => {
    const apiPost = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
    apiPost.mockResolvedValue({ data: { ok: true } });
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><ThemeProvider theme={createAppTheme('light')}>
      <ShareDialog open onClose={() => undefined} itemType="contract" itemId="c-1" itemName="SAP Maintenance" itemNumber={12} />
    </ThemeProvider></QueryClientProvider>);
    // The link opens the contract by its reference (lot R4); the send goes to the uuid's route.
    expect(screen.getByText(`${window.location.origin}/ops/contracts/CTR-12/overview`)).toBeInTheDocument();
    expect(screen.getByText('CTR-12')).toBeInTheDocument();
    const input = openRecipients();
    fireEvent.change(input, { target: { value: 'buyer@example.com' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await closeRecipients(input);
    fireEvent.click(await screen.findByRole('button', { name: 'share.sendEmail' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/contracts/c-1/share', expect.objectContaining({ recipient_emails: ['buyer@example.com'] })));
  });
});

describe('ShareDialog contract without its number', () => {
  it('links the contract by its uuid', () => {
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><ThemeProvider theme={createAppTheme('light')}>
      <ShareDialog open onClose={() => undefined} itemType="contract" itemId="c-1" itemName="SAP Maintenance" />
    </ThemeProvider></QueryClientProvider>);
    expect(screen.getByText(`${window.location.origin}/ops/contracts/c-1/overview`)).toBeInTheDocument();
  });
});

describe('ShareDialog limits', () => {
  it('sends to 20 recipients at most and shows the error the server returns', async () => {
    const apiPost = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
    apiPost.mockReset();
    apiPost.mockRejectedValue({ response: { status: 429, data: { message: 'ThrottlerException: Too Many Requests' } } });
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><ThemeProvider theme={createAppTheme('light')}>
      <ShareDialog open onClose={() => undefined} itemType="contract" itemId="c-1" itemName="SAP Maintenance" />
    </ThemeProvider></QueryClientProvider>);
    const input = openRecipients();
    const add = (email: string) => {
      fireEvent.change(input, { target: { value: email } });
      fireEvent.keyDown(input, { key: 'Enter' });
    };
    for (let i = 0; i < 21; i += 1) add(`person${i}@example.com`);
    expect(screen.getByText('errors:SHARE_TOO_MANY_RECIPIENTS')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'share.sendEmail', hidden: true })).toBeDisabled();
    // Back to 20: unticking one in the list removes it.
    fireEvent.click(screen.getByRole('option', { name: 'person0@example.com' }));
    await closeRecipients(input);
    const send = screen.getByRole('button', { name: 'share.sendEmail' });
    expect(screen.queryByText('errors:SHARE_TOO_MANY_RECIPIENTS')).not.toBeInTheDocument();
    expect(send).toBeEnabled();
    fireEvent.click(send);
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/contracts/c-1/share', expect.objectContaining({ recipient_emails: expect.any(Array) })));
    expect(apiPost.mock.calls[0][1].recipient_emails).toHaveLength(20);
    // A rate limit reads as a sentence, not as the server's exception name.
    expect(await screen.findByText('errors:SHARE_RATE_LIMITED')).toBeInTheDocument();
    // 21 recipients typed one by one redraw the dialog and its chips about 40 times (near 2 s
    // alone): the default 5 s fails it when other suites share the machine.
  }, 15_000);

  it('names the hourly link limit when the server refuses with a rate limit', async () => {
    const apiPost = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
    apiPost.mockReset();
    apiPost.mockRejectedValue({ response: { status: 429, data: { message: 'ThrottlerException: Too Many Requests' } } });
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><ThemeProvider theme={createAppTheme('light')}>
      <ShareDialog open onClose={() => undefined} itemType="contract" itemId="c-1" itemName="SAP Maintenance" />
    </ThemeProvider></QueryClientProvider>);
    const input = openRecipients();
    fireEvent.change(input, { target: { value: 'buyer@example.com' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await closeRecipients(input);
    fireEvent.click(screen.getByRole('button', { name: 'share.sendEmail' }));
    expect(await screen.findByText('errors:SHARE_RATE_LIMITED')).toBeInTheDocument();
    expect(screen.queryByText('errors:rate_limited')).not.toBeInTheDocument();
    expect(screen.queryByText('errors:SHARE_RECIPIENTS_RATE_LIMITED')).not.toBeInTheDocument();
  });

  it('names the recipient limit when the server refuses for too many recipients in the hour', async () => {
    const apiPost = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
    apiPost.mockReset();
    apiPost.mockRejectedValue({
      response: {
        status: 429,
        data: {
          code: 'SHARE_RECIPIENTS_RATE_LIMITED',
          message: 'You have reached the number of recipients allowed in the last hour. Try again later, or send to fewer people.',
        },
      },
    });
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><ThemeProvider theme={createAppTheme('light')}>
      <ShareDialog open onClose={() => undefined} itemType="contract" itemId="c-1" itemName="SAP Maintenance" />
    </ThemeProvider></QueryClientProvider>);
    const input = openRecipients();
    fireEvent.change(input, { target: { value: 'buyer@example.com' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await closeRecipients(input);
    fireEvent.click(screen.getByRole('button', { name: 'share.sendEmail' }));
    expect(await screen.findByText('errors:SHARE_RECIPIENTS_RATE_LIMITED')).toBeInTheDocument();
    expect(screen.queryByText('errors:SHARE_RATE_LIMITED')).not.toBeInTheDocument();
  });

  it('caps the personal message at the length the server accepts', () => {
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><ThemeProvider theme={createAppTheme('light')}>
      <ShareDialog open onClose={() => undefined} itemType="contract" itemId="c-1" itemName="SAP Maintenance" />
    </ThemeProvider></QueryClientProvider>);
    expect(screen.getByPlaceholderText('share.addPersonalMessage')).toHaveAttribute('maxLength', '2000');
  });
});

describe('ShareDialog keyboard', () => {
  const apiPost = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
  function renderShare(onClose = vi.fn()) {
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><ThemeProvider theme={createAppTheme('light')}>
      <ShareDialog open onClose={onClose} itemType="task" itemId="t-1" itemName="Task" />
    </ThemeProvider></QueryClientProvider>);
    return onClose;
  }

  beforeEach(() => {
    apiPost.mockReset();
    apiPost.mockResolvedValue({ data: { success: true, cannot_open: [] } });
  });

  it('carries its title, and Escape closes it without sending', () => {
    const onClose = renderShare();
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'share.sendLink' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(apiPost).not.toHaveBeenCalled();
  });

  it('adds an address on Enter in the recipients and never sends the mail from there', async () => {
    renderShare();
    const input = openRecipients();
    fireEvent.change(input, { target: { value: 'buyer@example.com' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('option', { name: 'buyer@example.com' })).toBeInTheDocument();
    await closeRecipients(input);
    expect(screen.getByRole('button', { name: 'share.sendEmail' })).toBeEnabled();

    // A recipient is chosen and the list is closed: an Enter from a one-line input of the field that
    // the list does not handle (the select's own input) does not send either.
    const fieldInput = document.querySelector<HTMLInputElement>('input.MuiSelect-nativeInput');
    expect(fieldInput).not.toBeNull();
    fireEvent.keyDown(fieldInput as HTMLInputElement, { key: 'Enter' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(apiPost).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'share.sendEmail' })).toBeEnabled();
  });

  it('stays open while the mail is on its way, then closes as before', async () => {
    let answer: (value: unknown) => void = () => undefined;
    apiPost.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const onClose = renderShare();
    const input = openRecipients();
    fireEvent.change(input, { target: { value: 'buyer@example.com' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await closeRecipients(input);
    fireEvent.click(screen.getByRole('button', { name: 'share.sendEmail' }));
    expect(await screen.findByRole('button', { name: 'share.sendEmail', busy: true })).toBeDisabled();

    const dialog = screen.getByRole('dialog', { name: 'share.sendLink' });
    fireEvent.click(screen.getByRole('button', { name: 'labels.closeDialog' }));
    fireEvent.click(screen.getByRole('button', { name: 'buttons.close' }));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => { answer({ data: { success: true, cannot_open: [] } }); });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('does not send without a recipient, whatever submits the dialog', () => {
    renderShare();
    const dialog = screen.getByRole('dialog', { name: 'share.sendLink' });
    fireEvent.keyDown(screen.getByPlaceholderText('share.addPersonalMessage'), { key: 'Enter' });
    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement);
    expect(screen.getByRole('button', { name: 'share.sendEmail' })).toBeDisabled();
    expect(apiPost).not.toHaveBeenCalled();
  });
});

describe('ShareDialog people who cannot open the item', () => {
  it('stays open after sending and names each chosen person who cannot open it', async () => {
    const apiPost = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
    apiPost.mockReset();
    apiPost.mockResolvedValue({ data: { success: true, cannot_open: [{ id: 'u-1', name: 'Hélène Dupré' }, { id: 'u-3', name: 'Marc Zola' }] } });
    const onClose = vi.fn();
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><ThemeProvider theme={createAppTheme('light')}>
      <ShareDialog open onClose={onClose} itemType="opex" itemId="item-1" itemName="Line" />
    </ThemeProvider></QueryClientProvider>);
    const input = openRecipients();
    fireEvent.change(input, { target: { value: 'buyer@example.com' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await closeRecipients(input);
    fireEvent.click(screen.getByRole('button', { name: 'share.sendEmail' }));

    expect(await screen.findByText('share.cannotOpen Hélène Dupré')).toBeInTheDocument();
    expect(screen.getByText('share.cannotOpen Marc Zola')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    // The link went: the recipients are cleared, so a second click does not send it again.
    expect(screen.queryByText('buyer@example.com')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'share.sendEmail' })).toBeDisabled();
  });

  it('closes after sending when everyone can open the item', async () => {
    const apiPost = (api as unknown as { post: ReturnType<typeof vi.fn> }).post;
    apiPost.mockReset();
    apiPost.mockResolvedValue({ data: { success: true, cannot_open: [] } });
    const onClose = vi.fn();
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><ThemeProvider theme={createAppTheme('light')}>
      <ShareDialog open onClose={onClose} itemType="task" itemId="t-1" itemName="Task" />
    </ThemeProvider></QueryClientProvider>);
    const input = openRecipients();
    fireEvent.change(input, { target: { value: 'buyer@example.com' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await closeRecipients(input);
    fireEvent.click(screen.getByRole('button', { name: 'share.sendEmail' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(screen.queryByText(/share\.cannotOpen/)).not.toBeInTheDocument();
  });
});
