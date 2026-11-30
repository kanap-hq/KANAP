import { createRef, type ComponentProps } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import ScoringEditor, { type ScoringEditorHandle } from './ScoringEditor';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const language = vi.hoisted(() => ({ current: 'en' }));
// The key alone, followed by the weight when one is given.
const stableT = (key: string, options?: { weight?: string }) => (options?.weight != null ? `${key} ${options.weight}` : key);

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: stableT, i18n: { language: language.current, resolvedLanguage: language.current } }),
}));
vi.mock('../../../api', () => ({ default: { get, post, patch: vi.fn(), delete: vi.fn() } }));

// As the API sends it: `weight` is a numeric column, so a string.
const CRITERIA = [
  {
    id: 'c-value',
    name: 'Value',
    enabled: true,
    inverted: false,
    weight: '1.00',
    values: [
      { id: 'v-low', label: 'Low', position: 0, triggers_mandatory_bypass: false },
      { id: 'v-high', label: 'High', position: 1, triggers_mandatory_bypass: false },
    ],
  },
  {
    id: 'c-cost',
    name: 'Cost',
    enabled: true,
    inverted: true,
    weight: '1.00',
    values: [
      { id: 'v-cheap', label: 'Cheap', position: 0, triggers_mandatory_bypass: false },
      { id: 'v-dear', label: 'Dear', position: 1, triggers_mandatory_bypass: false },
    ],
  },
  {
    id: 'c-old',
    name: 'Retired',
    enabled: false,
    inverted: false,
    weight: '1.00',
    values: [
      { id: 'v-a', label: 'A', position: 0, triggers_mandatory_bypass: false },
      { id: 'v-b', label: 'B', position: 1, triggers_mandatory_bypass: false },
    ],
  },
];

function priorityFigure(): string {
  const label = screen.getByText('editors.scoring.labels.priorityScore');
  return label.parentElement?.lastElementChild?.textContent ?? '';
}

function renderEditor(props: Partial<ComponentProps<typeof ScoringEditor>> = {}) {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <ScoringEditor
        family="requests"
        recordId="req-1"
        criteriaValues={{}}
        priorityOverride={false}
        overrideValue={null}
        overrideJustification={null}
        {...props}
      />
    </ThemeProvider>,
  );
}

describe('Request priority editor', () => {
  beforeEach(() => {
    get.mockReset();
    language.current = 'en';
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/criteria') return { data: CRITERIA };
      return { data: {} };
    });
  });

  it('shows no score until an enabled criterion is answered, then the live score', async () => {
    renderEditor();
    expect(await screen.findByText('Value')).toBeInTheDocument();
    expect(priorityFigure()).toBe('-');

    fireEvent.click(screen.getByRole('button', { name: 'High' }));
    await waitFor(() => expect(priorityFigure()).toBe('100'));
  });

  it('excludes a removed scale value from the weighted score', async () => {
    // Value has disappeared from the scale. Cost is the only remaining answer and scores 100.
    renderEditor({ criteriaValues: { 'c-value': 'v-removed', 'c-cost': 'v-cheap' } });
    expect(await screen.findByText('Cost')).toBeInTheDocument();
    expect(priorityFigure()).toBe('100');
  });

  it('ignores an answer stored for a disabled criterion', async () => {
    renderEditor({ criteriaValues: { 'c-old': 'v-b' } });
    expect(await screen.findByText('Value')).toBeInTheDocument();
    expect(priorityFigure()).toBe('-');
  });

  it('shows the override value when no criterion is answered', async () => {
    renderEditor({ priorityOverride: true, overrideValue: 72 });
    expect(await screen.findByText('Value')).toBeInTheDocument();
    expect(priorityFigure()).toBe('72');
  });

  it('shows the bypass mark on a scale value only when the setting is on', async () => {
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/criteria') {
        return {
          data: [{
            id: 'c-reg',
            name: 'Regulation',
            enabled: true,
            inverted: false,
            weight: '1.00',
            values: [
              { id: 'v-no', label: 'No', position: 0, triggers_mandatory_bypass: false },
              { id: 'v-yes', label: 'Required', position: 1, triggers_mandatory_bypass: true },
            ],
          }],
        };
      }
      return { data: {} };
    });
    const off = renderEditor();
    expect((await screen.findByRole('button', { name: /^Required/ })).textContent).toBe('Required');
    off.unmount();
    renderEditor({ mandatoryBypassEnabled: true });
    expect((await screen.findByRole('button', { name: 'Required *' })).textContent).toBe('Required *');
  });

  it('uses the recalculated score when the manual override is removed', async () => {
    const ref = createRef<ScoringEditorHandle>();
    const onScoreChange = vi.fn();
    post.mockResolvedValueOnce({ data: { priority_score: 72 } })
      .mockResolvedValueOnce({ data: { priority_score: null } });
    renderEditor({ ref, onScoreChange, priorityOverride: true, overrideValue: 72 });
    await screen.findByText('Cost');
    fireEvent.click(screen.getByRole('checkbox'));
    expect(priorityFigure()).toBe('-');
    await act(async () => { expect(await ref.current!.save()).toBeNull(); });
    expect(post.mock.calls).toEqual([
      ['/portfolio/criteria/requests/req-1/score', { criteria_values: {} }],
      ['/portfolio/criteria/requests/req-1/override', { enabled: false }],
    ]);
    expect(onScoreChange).toHaveBeenCalledWith(null);
  });

  it('writes the weight of a criterion with the decimal mark of the language', async () => {
    get.mockImplementation(async (url: string) => (
      url === '/portfolio/criteria' ? { data: [{ ...CRITERIA[0], weight: '1.50' }] } : { data: {} }
    ));
    language.current = 'fr';
    const french = renderEditor();
    expect(await screen.findByText('editors.scoring.values.weight 1,5')).toBeInTheDocument();
    french.unmount();
    language.current = 'en';
    renderEditor();
    expect(await screen.findByText('editors.scoring.values.weight 1.5')).toBeInTheDocument();
  });
});
