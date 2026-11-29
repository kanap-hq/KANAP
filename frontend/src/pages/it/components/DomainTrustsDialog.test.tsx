import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';
import DomainTrustsDialog from './DomainTrustsDialog';
import type { DomainOption } from '../../../services/itOpsSettings';

const stableT = (key: string, options?: Record<string, unknown>) => (options?.name ? `${key}:${options.name}` : key);
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: stableT, i18n: { language: 'en', resolvedLanguage: 'en' } }),
}));

const domains: DomainOption[] = [
  { code: 'workgroup', label: 'Workgroup', dns_suffix: '', system: true },
  { code: 'corp', label: 'Corp', dns_suffix: 'corp.example.com', trusts: [{ domain: 'lab', direction: 'two_way' }] },
  { code: 'lab', label: 'Lab', dns_suffix: 'lab.example.com' },
  { code: 'partner', label: 'Partner', dns_suffix: 'partner.example.com', trusts: [{ domain: 'corp', direction: 'outgoing' }] },
  { code: '', label: 'Unsaved', dns_suffix: '' },
];

function renderDialog(props: Partial<React.ComponentProps<typeof DomainTrustsDialog>> = {}) {
  const onSave = vi.fn();
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <DomainTrustsDialog domain={domains[1]} domains={domains} onClose={vi.fn()} onSave={onSave} {...props} />
    </ThemeProvider>,
  );
  return onSave;
}

describe('Domain trusts dialog', () => {
  it('changes a direction, adds a trusted domain among the other saved ones, and saves', () => {
    const onSave = renderDialog();
    expect(screen.getByText('Lab')).toBeInTheDocument();
    expect(screen.getByText('pages.settings.trusts.directionsHint')).toBeInTheDocument();
    // Partner trusts Corp: shown read only on Corp as an incoming trust.
    expect(screen.getByText('pages.settings.trusts.declaredElsewhere')).toBeInTheDocument();
    expect(screen.getByText('Partner (pages.settings.trusts.directions.incoming)')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'pages.settings.trusts.direction Lab' }));
    fireEvent.click(screen.getByRole('option', { name: 'pages.settings.trusts.directions.outgoing' }));
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'pages.settings.trusts.add' }));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Partner']);
    fireEvent.click(screen.getByRole('option', { name: 'Partner' }));
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.save' }));
    expect(onSave).toHaveBeenCalledWith([{ domain: 'lab', direction: 'outgoing' }, { domain: 'partner', direction: 'two_way' }]);
  });

  it('saves no trusts as absent after removing the last one', () => {
    const onSave = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'common:enumEditor.remove Lab' }));
    expect(screen.getByText('pages.settings.trusts.empty')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'common:buttons.save' }));
    expect(onSave).toHaveBeenCalledWith(undefined);
  });

  it('names every domain as the page shows it', () => {
    renderDialog({ nameOf: (domain) => `${domain.label} (shown)` });
    expect(screen.getByText('pages.settings.trusts.title:Corp (shown)')).toBeInTheDocument();
    expect(screen.getByText('Lab (shown)')).toBeInTheDocument();
    expect(screen.getByText('Partner (shown) (pages.settings.trusts.directions.incoming)')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'pages.settings.trusts.add' }));
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual(['Partner (shown)']);
  });
});
