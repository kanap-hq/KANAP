import type { ComponentProps } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import ProjectScoringEditor from './ProjectScoringEditor';

const get = vi.hoisted(() => vi.fn());
const language = vi.hoisted(() => ({ current: 'en' }));
// The key alone, followed by the weight when one is given.
const stableT = (key: string, options?: { weight?: string }) => (options?.weight != null ? `${key} ${options.weight}` : key);

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: stableT, i18n: { language: language.current, resolvedLanguage: language.current } }),
}));
vi.mock('../../../api', () => ({ default: { get, post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

// As the API sends it: `weight` is a numeric column, so a string.
const CRITERIA = [{
  id: 'c-reg',
  name: 'Regulation',
  enabled: true,
  inverted: false,
  weight: '1.00',
  values: [
    { id: 'v-no', label: 'No', position: 0, triggers_mandatory_bypass: false },
    { id: 'v-yes', label: 'Required', position: 1, triggers_mandatory_bypass: true },
  ],
}];

const COST = {
  id: 'c-cost',
  name: 'Cost',
  enabled: true,
  inverted: true,
  weight: '2.00',
  values: [
    { id: 'v-cheap', label: 'Cheap', position: 0, triggers_mandatory_bypass: false },
    { id: 'v-dear', label: 'Dear', position: 1, triggers_mandatory_bypass: false },
  ],
};

function priorityFigure(): string {
  const label = screen.getByText('editors.scoring.labels.priorityScore');
  return label.parentElement?.lastElementChild?.textContent ?? '';
}

function renderEditor(props: Partial<ComponentProps<typeof ProjectScoringEditor>> = {}) {
  return render(
    <ThemeProvider theme={createAppTheme('light')}>
      <ProjectScoringEditor
        projectId="prj-1"
        criteriaValues={{}}
        priorityScore={50}
        priorityOverride={false}
        overrideValue={null}
        overrideJustification={null}
        {...props}
      />
    </ThemeProvider>,
  );
}

describe('ProjectScoringEditor bypass mark', () => {
  beforeEach(() => {
    get.mockReset();
    language.current = 'en';
    get.mockImplementation(async (url: string) => {
      if (url === '/portfolio/criteria') return { data: CRITERIA };
      return { data: {} };
    });
  });

  it('shows the bypass mark on a scale value only when the setting is on', async () => {
    const off = renderEditor();
    expect((await screen.findByRole('button', { name: /^Required/ })).textContent).toBe('Required');
    off.unmount();
    renderEditor({ mandatoryBypassEnabled: true });
    expect((await screen.findByRole('button', { name: 'Required *' })).textContent).toBe('Required *');
  });

  it('shows no score until an enabled criterion is answered, then the weighted live score', async () => {
    get.mockImplementation(async (url: string) => (url === '/portfolio/criteria' ? { data: [...CRITERIA, COST] } : { data: {} }));
    renderEditor({ priorityScore: null });
    expect(await screen.findByText('Cost')).toBeInTheDocument();
    expect(priorityFigure()).toBe('-');
    expect(screen.getByText('editors.scoring.values.weight 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Required' }));
    // (100 x 1 + 100 x 2) / 3: an empty reversed Cost counts at the top of its scale.
    await waitFor(() => expect(priorityFigure()).toBe('100'));
    fireEvent.click(screen.getByRole('button', { name: 'Dear' }));
    // (100 x 1 + 0 x 2) / 3
    await waitFor(() => expect(priorityFigure()).toBe('33'));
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
