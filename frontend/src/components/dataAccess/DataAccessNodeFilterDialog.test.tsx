import React from 'react';
import { fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';

const theme = createAppTheme('light');
const render = (ui: React.ReactElement) => rtlRender(ui, {
  wrapper: ({ children }) => <ThemeProvider theme={theme}>{children}</ThemeProvider>,
});

vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } };
  return { useTranslation: () => translation };
});

// The picker itself has its own tests through the data access panel: here it only picks one company.
vi.mock('./DataAccessNodePicker', () => ({
  default: ({ onPick }: { onPick: (node: { type: string; id: string }) => void }) => (
    <button type="button" onClick={() => onPick({ type: 'company', id: 'c1' })}>Pick company</button>
  ),
}));

import DataAccessNodeFilterDialog from './DataAccessNodeFilterDialog';

describe('DataAccessNodeFilterDialog', () => {
  it('picks a node and closes', () => {
    const onClose = vi.fn();
    const onPick = vi.fn();
    render(<DataAccessNodeFilterDialog open onClose={onClose} onPick={onPick} />);
    expect(screen.getByRole('dialog', { name: 'admin:dataAccess.filters.node' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pick company' }));
    expect(onPick).toHaveBeenCalledWith({ type: 'company', id: 'c1' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape without picking anything', () => {
    const onClose = vi.fn();
    const onPick = vi.fn();
    render(<DataAccessNodeFilterDialog open onClose={onClose} onPick={onPick} />);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('offers Cancel and no main action', () => {
    const onClose = vi.fn();
    render(<DataAccessNodeFilterDialog open onClose={onClose} onPick={() => undefined} />);
    expect(screen.queryByRole('button', { name: 'buttons.save' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'buttons.cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
