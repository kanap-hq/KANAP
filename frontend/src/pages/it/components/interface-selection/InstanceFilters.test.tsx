import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import InstanceFilters from './InstanceFilters';
import {
  instanceSelectionCount, interfaceExportWarningKeys, interfaceTargetSort, isInterfaceQueryRefusal, readInstanceSelection,
  writeInstanceSelection,
  type InstanceSelection,
} from './instanceSelection';

/** The two filters with their selection held as a page would, every change recorded. */
function Harness({ initial = {}, changes = [], inline }: { initial?: InstanceSelection; changes?: InstanceSelection[]; inline?: boolean }) {
  const [value, setValue] = React.useState<InstanceSelection>(initial);
  return (
    <ThemeProvider theme={createAppTheme('light')}>
      <InstanceFilters inline={inline} value={value} onChange={(next) => { changes.push(next); setValue(next); }} />
    </ThemeProvider>
  );
}

const filter = (label: string) => screen.getByRole('combobox', { name: label });
const choose = (label: string, option: string) => {
  fireEvent.mouseDown(filter(label));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
};

describe('InstanceFilters', () => {
  beforeEach(async () => { await i18n.changeLanguage('en'); });
  afterEach(() => cleanup());

  it.each([false, true])('gives each choice the exact parameter of the server (beside its label: %s)', (inline) => {
    const changes: InstanceSelection[] = [];
    render(<Harness inline={inline} changes={changes} />);
    expect(filter('Environment')).toHaveTextContent('All');
    expect(filter('Deployments')).toHaveTextContent('All');
    choose('Environment', 'QA');
    choose('Deployments', 'At least one in Prod');
    choose('Deployments', "At least one outside the instance's environment");
    choose('Deployments', 'Flow across two environments');
    choose('Environment', 'All');
    choose('Deployments', 'All');
    expect(changes).toEqual([
      { environment: 'qa' },
      { environment: 'qa', used_environment: 'prod' },
      { environment: 'qa', outside_interface_instance_environment: 'true' },
      { environment: 'qa', cross_environment: 'true' },
      { environment: undefined, cross_environment: 'true' },
      {},
    ]);
  });

  it('reads the several conditions of an address as one choice, which another choice replaces', () => {
    const changes: InstanceSelection[] = [];
    render(<Harness initial={{ environment: 'qa', used_environment: 'prod', cross_environment: 'true' }} changes={changes} />);
    expect(filter('Deployments')).toHaveTextContent('Flow across two environments, At least one in Prod');
    choose('Deployments', 'Flow across two environments');
    expect(changes).toEqual([{ environment: 'qa', cross_environment: 'true' }]);
    expect(filter('Deployments')).toHaveTextContent(/^Flow across two environments$/);
  });

  it('shows an environment written in capitals as chosen, and a value that is no environment as "All"', () => {
    render(<Harness initial={readInstanceSelection(new URLSearchParams('environment=QA&used_environment=nowhere'))} />);
    expect(filter('Environment')).toHaveTextContent('QA');
    expect(filter('Deployments')).toHaveTextContent('All');
    expect(document.body.textContent).not.toContain('nowhere');
  });

  it('speaks French with the words of the model', async () => {
    await i18n.changeLanguage('fr');
    render(<Harness />);
    expect(filter('Environnement')).toHaveTextContent('Tous');
    fireEvent.mouseDown(filter('Déploiements'));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent).slice(0, 4)).toEqual(
      ['Tous', "Au moins un hors de l'environnement de l'instance", 'Flux entre deux environnements', 'Au moins un en Prod']);
  });
});

describe('instance selection in an address', () => {
  it('reads the four parameters in lower case, as the server does, and leaves out "all" and a flag set to false', () => {
    const params = new URLSearchParams('environment=QA&used_environment=prod&outside_interface_instance_environment=false&cross_environment=true&companies=x&sort=name:ASC');
    expect(readInstanceSelection(params)).toEqual({ environment: 'qa', used_environment: 'prod', cross_environment: 'true' });
    expect(readInstanceSelection(new URLSearchParams('environment=ALL&outside_interface_instance_environment=FALSE'))).toEqual({});
    expect(readInstanceSelection(new URLSearchParams('environment=Nowhere'))).toEqual({ environment: 'nowhere' });
    expect(readInstanceSelection(new URLSearchParams('legs_environment=qa&environment=prod'), 'legs_')).toEqual({ environment: 'qa' });
  });

  it('writes a selection in place of the previous one, other parameters kept', () => {
    const before = new URLSearchParams('sort=name:ASC&environment=prod&cross_environment=true');
    expect(writeInstanceSelection(before, { used_environment: 'prod' }).toString()).toBe('sort=name%3AASC&used_environment=prod');
    expect(writeInstanceSelection(before, {}, 'legs_').toString()).toBe(before.toString());
    expect(instanceSelectionCount({ environment: 'qa', used_environment: 'prod' })).toBe(2);
  });

  it('sorts the two count columns of today on the counter they show, the others on their own id', () => {
    expect(interfaceTargetSort('environment_coverage:DESC')).toBe('environment_count:DESC');
    expect(interfaceTargetSort('bindings_count:ASC')).toBe('usage_count:ASC');
    for (const sort of ['interface_instance_count:ASC', 'name:ASC']) expect(interfaceTargetSort(sort)).toBe(sort);
  });

  it('knows the refusal of a parameter and words only the warnings it knows', () => {
    expect(isInterfaceQueryRefusal({ response: { status: 400, data: { code: 'INTERFACE_QUERY_INVALID', message: 'Invalid environment "x"', params: { field: 'environment' } } } })).toBe(true);
    expect(isInterfaceQueryRefusal({ response: { status: 400, data: { code: 'OTHER' } } })).toBe(false);
    expect(interfaceExportWarningKeys(['INTERFACE_FILE_LINKS_WITHHELD', 'UNKNOWN', 'INTERFACE_FILE_LINKS_WITHHELD']))
      .toEqual(['components.interfaceSelection.linksWithheld']);
  });
});
