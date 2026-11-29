import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import i18n from '../../../i18n';
import { createAppTheme } from '../../../config/ThemeContext';
import { environmentLabel } from '../../../utils/applicationEnvironments';
import { RuleEnvironmentsField } from './InterfaceMappingTab';

const label = (value: string) => environmentLabel(i18n.getFixedT(null, ['it', 'common']), value);
const name = () => i18n.t('it:workspace.interface.mapping.columns.environments');

function renderField(options: string[], value: string[]) {
  const onChange = vi.fn();
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <RuleEnvironmentsField options={options.map((option) => ({ value: option }))} value={value} onChange={onChange} disabled={false} />
    </ThemeProvider>,
  );
  return onChange;
}

describe('RuleEnvironmentsField', () => {
  it('reads every declared environment while none is ticked, and sends the one ticked', () => {
    const onChange = renderField(['prod', 'dev'], []);
    const field = screen.getByRole('combobox', { name: name() });
    expect(field).toHaveTextContent(i18n.t('it:workspace.interface.mapping.allDeclaredEnvironments'));

    fireEvent.mouseDown(field);
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getAllByRole('option').map((option) => option.textContent)).toEqual([
      i18n.t('it:workspace.interface.mapping.allDeclaredEnvironments'),
      label('prod'),
      label('dev'),
    ]);
    fireEvent.click(within(listbox).getByRole('option', { name: label('dev') }));
    expect(onChange).toHaveBeenLastCalledWith(['dev']);
  });

  it('names the environments ticked, and goes back to all of them from the first row', () => {
    const onChange = renderField(['prod', 'dev'], ['prod']);
    const field = screen.getByRole('combobox', { name: name() });
    expect(field).toHaveTextContent(label('prod'));

    fireEvent.mouseDown(field);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: i18n.t('it:workspace.interface.mapping.allDeclaredEnvironments') }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('offers nothing to tick when the interface declares no environment', () => {
    renderField([], []);
    const field = screen.getByRole('combobox', { name: name() });
    expect(field).toHaveAttribute('aria-disabled', 'true');
    expect(field).toHaveTextContent(i18n.t('it:workspace.interface.mapping.noEnvironments'));
  });
});
