import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { KanapDialogProvider } from '../design';
import RecordAddress from './RecordAddress';
import useDraftCreation, { type DraftCreated } from './creation/useDraftCreation';

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));
vi.mock('../../api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

type Post = (name: string) => Promise<DraftCreated | null>;

/** One page for the draft and for the records, as most families have: the draft is its state. */
function ThingPage({ post }: { post: Post }) {
  const id = String(useParams().id);
  const [name, setName] = React.useState('');
  const isCreate = id === 'new';
  const creation = useDraftCreation({
    isCreate, family: 'things', apiBase: '/things', recordId: isCreate ? null : id, listPath: '/things',
    recordLabel: 'The thing', ready: () => !!name, post: () => post(name),
  });
  const { attempt } = creation;
  React.useEffect(() => { attempt(); }, [attempt, name]);
  return isCreate ? <input aria-label="name" value={name} onChange={(event) => setName(event.target.value)} /> : <h1>{id}</h1>;
}

function Moves() {
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="where">{useLocation().pathname}</output>
      <button type="button" onClick={() => navigate('/things/T-1/overview')}>open T-1</button>
      <button type="button" onClick={() => navigate(-1)}>back</button>
    </>
  );
}

it.each(['before', 'after'])('opens an empty draft, that can be written, on the way back %s the write of the draft left ends', async (moment) => {
  const answers: Array<(value: DraftCreated) => void> = [];
  const post = vi.fn<Post>(() => new Promise((resolve) => { answers.push(resolve); }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <KanapDialogProvider>
        <MemoryRouter initialEntries={['/things/new/overview']}>
          <Moves />
          <Routes>
            <Route element={<RecordAddress />}>
              <Route path="/things/:id/:tab" element={<ThingPage post={post} />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </KanapDialogProvider>
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText('name'), { target: { value: 'First' } });
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('button', { name: 'open T-1' }));
  expect(screen.getByRole('heading', { name: 'T-1' })).toBeInTheDocument();
  const back = () => fireEvent.click(screen.getByRole('button', { name: 'back' }));
  if (moment === 'before') back();
  await act(async () => { answers[0]({ id: 'id-2', token: 'token-2', path: '/things/T-2/overview' }); });
  if (moment === 'after') back();

  expect(screen.getByTestId('where')).toHaveTextContent('/things/new/overview');
  // The first one is written: its draft is not offered, nor sent, again.
  expect(post).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('name', { selector: 'input' })).toHaveValue('');

  fireEvent.change(screen.getByLabelText('name', { selector: 'input' }), { target: { value: 'Second' } });
  await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
  expect(post).toHaveBeenLastCalledWith('Second');
  await act(async () => { answers[1]({ id: 'id-3', token: 'token-3', path: '/things/T-3/overview' }); });
  await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/things/T-3/overview'));
});
