import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import ReportExclusionPicker from './ReportExclusionPicker';

// With nothing excluded, the exclusion fields of the budget reports say so in one word, agreed
// with the noun of their label, rather than repeating the label as an instruction.
const SHIPPED: Array<[string, 'Items' | 'Accounts' | 'Categories', string]> = [
  ['en', 'Items', 'None'], ['en', 'Accounts', 'None'], ['en', 'Categories', 'None'],
  ['fr', 'Items', 'Aucune'], ['fr', 'Accounts', 'Aucun'], ['fr', 'Categories', 'Aucune'],
  ['de', 'Items', 'Keine'], ['de', 'Accounts', 'Keine'], ['de', 'Categories', 'Keine'],
  ['es', 'Items', 'Ninguna'], ['es', 'Accounts', 'Ninguna'], ['es', 'Categories', 'Ninguno'],
];

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('the exclusion fields of the budget reports, nothing excluded', () => {
  it.each(SHIPPED)('%s: exclude %s reads "%s"', async (language, what, word) => {
    await i18n.changeLanguage(language);
    const label = i18n.t(`ops:reports.filters.exclude${what}`);
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <ReportExclusionPicker
          label={label}
          placeholder={i18n.t(`ops:reports.filters.exclude${what}Placeholder`)}
          noOptionsText=""
          options={[]}
          loading={false}
          value={[]}
          onChange={() => undefined}
        />
      </ThemeProvider>,
    );
    const field = screen.getByRole('combobox', { hidden: true });
    expect(field.textContent).toBe(word);
    // The field is named by its label, then by itself (`aria-labelledby`): "Exclude accounts None".
    const names = (field.getAttribute('aria-labelledby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent);
    expect(names).toEqual([label, word]);
  });
});
