import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it } from 'vitest';
import i18n from '../../../i18n';
import { createAppTheme } from '../../../config/ThemeContext';
import TaskLabelsField from './TaskLabelsField';

function Labels() {
  const [labels, setLabels] = useState(['urgent', 'cellar']);
  return (
    <ThemeProvider theme={createAppTheme('light')}>
      <TaskLabelsField labels={labels} onChange={setLabels} />
    </ThemeProvider>
  );
}

describe('TaskLabelsField', () => {
  it('keeps an unticked label in the open list, so it can be ticked again', () => {
    render(<Labels />);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: i18n.t('portfolio:workspace.task.sidebar.fields.labels'), hidden: true }));
    const rows = () => within(screen.getByRole('listbox')).getAllByRole('option')
      .map((option) => [option.textContent, option.getAttribute('aria-selected')]);
    expect(rows()).toEqual([['urgent', 'true'], ['cellar', 'true']]);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'urgent' }));
    expect(rows()).toEqual([['urgent', 'false'], ['cellar', 'true']]);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'urgent' }));
    expect(rows()).toEqual([['urgent', 'true'], ['cellar', 'true']]);
  });
});
