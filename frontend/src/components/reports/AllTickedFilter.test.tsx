import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { createAppTheme } from '../../config/ThemeContext';
import AllTickedFilter from './AllTickedFilter';

describe('AllTickedFilter whose values could not be read', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('says only that the values could not be loaded, in the reader language', async () => {
    await i18n.changeLanguage('fr');
    render(
      <ThemeProvider theme={createAppTheme('light')}>
        <AllTickedFilter label="Sources" options={undefined} failed all ids={[]} onChange={() => {}} allLabel="Toutes les sources" />
      </ThemeProvider>,
    );
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Sources' }));
    const popover = document.querySelector('.MuiPopover-paper') as HTMLElement;
    const search = i18n.t('common:selects.multiChoiceSearch');
    expect(popover.textContent?.replace(search, '').trim()).toBe(i18n.t('common:messages.loadFailed'));
    expect(screen.queryByText('No options')).toBeNull();
  });
});
