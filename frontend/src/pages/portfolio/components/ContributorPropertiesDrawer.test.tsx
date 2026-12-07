import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { createAppTheme } from '../../../config/ThemeContext';
import ContributorPropertiesDrawer, {
  type ContributorDrawerOption,
  type ContributorDrawerStream,
  type ContributorDrawerTeam,
  type ContributorDrawerValues,
} from './ContributorPropertiesDrawer';

vi.mock('../../../api', () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: { items: [], has_more: false } })), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

// The manager picker queries the directory on its own; this test is about the team and the
// contract type, so the picker stands in for it.
vi.mock('../../../components/fields/UserSelect', () => ({ default: () => <div data-testid="user-select" /> }));

const theme = createAppTheme('light');

const values = (over: Partial<ContributorDrawerValues> = {}): ContributorDrawerValues => ({
  job_title: null,
  team_id: null,
  manager_user_id: null,
  manager_source: null,
  employment_type_id: null,
  project_availability: 10,
  default_source_id: null,
  default_category_id: null,
  default_stream_id: null,
  default_company_id: null,
  ...over,
});

const TEAMS: ContributorDrawerTeam[] = [{ id: 'team-9', name: 'Affinage', is_active: true }];
const TYPES: ContributorDrawerOption[] = [{ id: 'et-9', name: 'Consultant', is_active: true, is_system: false }];

/** The record holds a team and a contract type; the lists start empty, as they do while loading. */
function renderDrawer() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onChange = vi.fn();
  const element = (teams: ContributorDrawerTeam[], employmentTypes: ContributorDrawerOption[]) => (
    <ThemeProvider theme={theme}>
      <QueryClientProvider client={client}>
        <ContributorPropertiesDrawer
          values={values({ team_id: 'team-9', employment_type_id: 'et-9' })}
          teams={teams}
          employmentTypes={employmentTypes}
          sources={[]}
          categories={[]}
          streams={[] as ContributorDrawerStream[]}
          showTeam
          canEdit
          canManageTeams
          canEditJobTitle={false}
          jobTitleFromEntra={false}
          canReadCompanies={false}
          onChange={onChange}
        />
      </QueryClientProvider>
    </ThemeProvider>
  );
  const view = render(element([], []));
  return { onChange, arrive: (teams: ContributorDrawerTeam[], employmentTypes: ContributorDrawerOption[]) => view.rerender(element(teams, employmentTypes)) };
}

/** The property row whose label is `label` (the label box is the direct parent of the text). */
function fieldRow(label: string): HTMLElement {
  const row = screen.getByText(label).parentElement;
  if (!row) throw new Error(`missing row for ${label}`);
  return row;
}

describe('ContributorPropertiesDrawer selects while their lists load', () => {
  // MUI writes its out-of-range warning through console.warn (SelectInput); both channels are
  // watched so the check holds whichever one the installed version uses.
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  const outOfRange = () => [...warn.mock.calls, ...error.mock.calls]
    .map((call) => String(call[0]))
    .filter((text) => text.includes('out-of-range'));

  beforeEach(async () => {
    await i18n.changeLanguage('en');
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
    error.mockRestore();
  });

  // The open menu hides the rest of the app from the accessibility tree (MUI's ModalManager), so
  // each test opens its list last and never queries the field again while the menu is open.

  it('keeps the held team in the field while the team list is empty, and warns nothing', () => {
    const { onChange } = renderDrawer();

    expect(outOfRange()).toEqual([]);
    // The field shows what it shows today for a team the list does not name: MUI's blank (a
    // zero-width space), never the raw id.
    expect(within(fieldRow('Team')).getByRole('combobox').textContent).toBe('\u200B');
    expect(onChange).not.toHaveBeenCalled();

    // The open list gains no row while the list is empty: the invite only.
    fireEvent.mouseDown(within(fieldRow('Team')).getByRole('combobox'));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Unassigned']);
  });

  it('names the team the record holds once the list arrives, without a save', () => {
    const { onChange, arrive } = renderDrawer();

    // The teams arrive with the team the record holds: the field names it, the value stays selected.
    arrive(TEAMS, []);
    expect(outOfRange()).toEqual([]);
    expect(within(fieldRow('Team')).getByRole('combobox')).toHaveTextContent('Affinage');
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.mouseDown(within(fieldRow('Team')).getByRole('combobox'));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Unassigned', 'Affinage']);
    expect(within(screen.getByRole('listbox')).getByRole('option', { name: 'Affinage' })).toHaveAttribute('aria-selected', 'true');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps the held contract type in the field while the type list is empty, and warns nothing', () => {
    const { onChange } = renderDrawer();

    expect(outOfRange()).toEqual([]);
    expect(within(fieldRow('Contract type')).getByRole('combobox').textContent).toBe('\u200B');

    // The open list gains no row: the type select has no invite, so it stays empty.
    fireEvent.mouseDown(within(fieldRow('Contract type')).getByRole('combobox'));
    expect(within(screen.getByRole('listbox')).queryAllByRole('option')).toHaveLength(0);
  });

  it('names the contract type the record holds once the list arrives, without a save', () => {
    const { onChange, arrive } = renderDrawer();

    // The types arrive with the type the record holds: the field names it, the value stays selected.
    arrive([], TYPES);
    expect(outOfRange()).toEqual([]);
    expect(within(fieldRow('Contract type')).getByRole('combobox')).toHaveTextContent('Consultant');
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.mouseDown(within(fieldRow('Contract type')).getByRole('combobox'));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Consultant']);
    expect(within(screen.getByRole('listbox')).getByRole('option', { name: 'Consultant' })).toHaveAttribute('aria-selected', 'true');
    expect(onChange).not.toHaveBeenCalled();
  });
});