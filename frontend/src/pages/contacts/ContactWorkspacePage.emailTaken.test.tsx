import '../../i18n';
import i18n from 'i18next';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material/styles';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import { KanapDialogProvider } from '../../components/design';
import { resetCreationStore } from '../../components/workspace/creation/creationStore';

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ hasLevel: () => true, profile: { id: 'user-1' }, dataAccess: null }),
}));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../workspace/hooks/useRecentlyViewed', () => ({
  useRecentlyViewed: () => ({ items: [], addToRecent: vi.fn(), clearRecent: vi.fn() }),
}));
// The supplier picker searches the API: a plain input stands in.
vi.mock('../../components/fields/SupplierSelect', () => ({
  default: (props: { label?: string; value: string | null }) => <input aria-label={props.label} value={props.value ?? ''} readOnly />,
}));

import api from '../../api';
import ContactWorkspacePage from './ContactWorkspacePage';

const mocked = api as unknown as Record<'get' | 'post' | 'patch' | 'delete', ReturnType<typeof vi.fn>>;

function renderNew() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <KanapDialogProvider>
          <MemoryRouter initialEntries={['/master-data/contacts/new/overview']}>
            <Routes>
              <Route path="/master-data/contacts/:id/:tab" element={<ContactWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </KanapDialogProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

/** A new contact whose email is given (Enter), refused by the server with `refusal`. */
async function createRefused(refusal: unknown) {
  mocked.post.mockRejectedValue(refusal);
  renderNew();
  const drawer = screen.getByRole('complementary');
  const email = within(drawer).getByLabelText('E-mail');
  act(() => email.focus());
  fireEvent.change(email, { target: { value: 'alex@example.com' } });
  fireEvent.keyDown(email, { key: 'Enter' });
  await waitFor(() => expect(mocked.post).toHaveBeenCalledTimes(1));
  return drawer;
}

describe('ContactWorkspacePage, an address another contact has (in French)', () => {
  beforeAll(async () => { await i18n.changeLanguage('fr'); });
  afterAll(async () => { await i18n.changeLanguage('en'); });
  beforeEach(() => {
    vi.clearAllMocks();
    resetCreationStore();
    mocked.get.mockResolvedValue({ data: { items: [] } });
  });

  it('says it under the email, by the code of the refusal', async () => {
    const drawer = await createRefused({
      response: { status: 400, data: { statusCode: 400, error: 'Bad Request', code: 'CONTACT_EMAIL_TAKEN', message: 'A contact with this email already exists' } },
    });
    expect(await within(drawer).findByText('Un autre contact utilise déjà cet e-mail.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows another refusal that names the email above the page, with its own sentence', async () => {
    await createRefused({ response: { status: 400, data: { statusCode: 400, error: 'Bad Request', message: 'email is required' } } });
    expect(await screen.findByRole('alert')).toHaveTextContent('email is required');
    expect(screen.queryByText('Un autre contact utilise déjà cet e-mail.')).toBeNull();
  });
});
