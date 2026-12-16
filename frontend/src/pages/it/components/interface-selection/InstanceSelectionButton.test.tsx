import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../../../i18n';
import { createAppTheme } from '../../../../config/ThemeContext';
import InstanceSelectionButton from './InstanceSelectionButton';
import {
  instanceSelectionCount, interfaceExportWarningKeys, interfaceTargetSort, isInterfaceQueryRefusal, readInstanceSelection,
  writeInstanceSelection,
  type InstanceSelection,
} from './instanceSelection';

/** The button with its selection held as a page would, every change recorded. */
function Harness({ initial = {}, changes }: { initial?: InstanceSelection; changes: InstanceSelection[] }) {
  const [value, setValue] = React.useState<InstanceSelection>(initial);
  return (
    <ThemeProvider theme={createAppTheme('light')}>
      <InstanceSelectionButton value={value} onChange={(next) => { changes.push(next); setValue(next); }} />
    </ThemeProvider>
  );
}

const choose = (label: string, option: string) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
};

describe('InstanceSelectionButton', () => {
  beforeEach(async () => { await i18n.changeLanguage('en'); });
  afterEach(() => cleanup());

  it('gives each setting of the menu the exact parameter of the server, one value each', () => {
    const changes: InstanceSelection[] = [];
    render(<Harness changes={changes} />);
    fireEvent.click(screen.getByRole('button', { name: 'Instances' }));
    expect(screen.getByRole('combobox', { name: 'Instance environment' })).toHaveTextContent('All');
    expect(screen.getByRole('combobox', { name: 'Uses a deployment in' })).toHaveTextContent('Any');
    choose('Instance environment', 'QA');
    choose('Uses a deployment in', 'Prod');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Uses another environment than its own' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Crosses environments' }));
    expect(changes).toEqual([
      { environment: 'qa' },
      { environment: 'qa', used_environment: 'prod' },
      { environment: 'qa', used_environment: 'prod', outside_interface_instance_environment: 'true' },
      { environment: 'qa', used_environment: 'prod', outside_interface_instance_environment: 'true', cross_environment: 'true' },
    ]);
    // Back to "All" and off: the setting leaves the selection.
    choose('Instance environment', 'All');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Crosses environments' }));
    expect(changes[changes.length - 1]).toEqual({ used_environment: 'prod', outside_interface_instance_environment: 'true' });
  });

  it('shows the number of settings in use on the button and clears them in one click', () => {
    const changes: InstanceSelection[] = [];
    render(<Harness initial={{ environment: 'prod', cross_environment: 'true' }} changes={changes} />);
    expect(screen.getByRole('button', { name: 'Instances (2)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear the instance selection' }));
    expect(changes).toEqual([{}]);
    expect(screen.getByRole('button', { name: 'Instances' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear the instance selection' })).toBeNull();
  });

  it('shows an environment written in capitals as chosen, and announces its menu as a dialog', () => {
    render(<Harness initial={readInstanceSelection(new URLSearchParams('environment=QA'))} changes={[]} />);
    const button = screen.getByRole('button', { name: 'Instances (1)' });
    expect(button.getAttribute('aria-haspopup')).toBe('dialog');
    fireEvent.click(button);
    expect(screen.getByRole('dialog', { name: 'Instances' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Instance environment' })).toHaveTextContent('QA');
  });

  it('shows a value written by hand that is no environment as "All", still counted', () => {
    render(<Harness initial={{ environment: 'nowhere' }} changes={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Instances (1)' }));
    expect(screen.getByRole('combobox', { name: 'Instance environment' })).toHaveTextContent('All');
    expect(document.body.textContent).not.toContain('nowhere');
  });

  it('speaks French with the words of the model', async () => {
    await i18n.changeLanguage('fr');
    render(<Harness changes={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Instances' }));
    expect(screen.getByRole('combobox', { name: 'Rattachement' })).toHaveTextContent('Tous');
    expect(screen.getByRole('combobox', { name: 'Utilise un déploiement de' })).toHaveTextContent('Indifférent');
    expect(screen.getByRole('checkbox', { name: 'Utilise un autre environnement que son rattachement' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Passage entre environnements' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/flux/i);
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
    for (const sort of ['interface_instance_count:ASC', 'shared_leg_count:DESC', 'name:ASC']) expect(interfaceTargetSort(sort)).toBe(sort);
  });

  it('knows the refusal of a parameter and words only the warnings it knows', () => {
    expect(isInterfaceQueryRefusal({ response: { status: 400, data: { code: 'INTERFACE_QUERY_INVALID', message: 'Invalid environment "x"', params: { field: 'environment' } } } })).toBe(true);
    expect(isInterfaceQueryRefusal({ response: { status: 400, data: { code: 'OTHER' } } })).toBe(false);
    expect(interfaceExportWarningKeys(['INTERFACE_FILE_LINKS_WITHHELD', 'UNKNOWN', 'INTERFACE_FILE_LINKS_WITHHELD']))
      .toEqual(['components.interfaceSelection.linksWithheld']);
  });
});
