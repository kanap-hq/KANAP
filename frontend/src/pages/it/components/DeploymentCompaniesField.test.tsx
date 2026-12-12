import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../../config/ThemeContext';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en', resolvedLanguage: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => undefined },
}));

import DeploymentCompaniesField, { type DeploymentCompaniesValue } from './DeploymentCompaniesField';

const ALL = 'workspace.application.deployments.allCompanies';
const FIELD = 'workspace.application.deployments.companies';
const OFFERED = [{ id: 'c-2', name: 'Kaas BV' }, { id: 'c-1', name: 'Fromage SA' }];

function renderField(value: DeploymentCompaniesValue) {
  const onChange = vi.fn();
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <DeploymentCompaniesField offered={OFFERED} value={value} onChange={onChange} />
    </ThemeProvider>,
  );
  fireEvent.mouseDown(screen.getByRole('combobox', { name: FIELD }));
  return onChange;
}
const listed = () => within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.textContent);

describe('DeploymentCompaniesField', () => {
  afterEach(cleanup);

  it('leads with All companies of the application, ticked for a shared deployment, then the companies by name', () => {
    renderField({ shared: true, companies: [] });
    expect(listed()).toEqual([ALL, 'Fromage SA', 'Kaas BV']);
    expect(screen.getByRole('option', { name: ALL })).toHaveAttribute('aria-selected', 'true');
  });

  it('restricts a shared deployment to the company ticked', () => {
    const onChange = renderField({ shared: true, companies: [] });
    fireEvent.click(screen.getByRole('option', { name: 'Kaas BV' }));
    expect(onChange).toHaveBeenCalledWith({ shared: false, companies: [{ id: 'c-2', name: 'Kaas BV' }] });
  });

  it('changes nothing when All companies is unticked alone', () => {
    const onChange = renderField({ shared: true, companies: [] });
    fireEvent.click(screen.getByRole('option', { name: ALL }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shares the deployment again when All companies is ticked', () => {
    const onChange = renderField({ shared: false, companies: [{ id: 'c-1', name: 'Fromage SA' }] });
    expect(screen.getByRole('option', { name: ALL })).toHaveAttribute('aria-selected', 'false');
    fireEvent.click(screen.getByRole('option', { name: ALL }));
    expect(onChange).toHaveBeenCalledWith({ shared: true, companies: [] });
  });

  it('shares the deployment again when its last company is unticked', () => {
    const onChange = renderField({ shared: false, companies: [{ id: 'c-1', name: 'Fromage SA' }] });
    fireEvent.click(screen.getByRole('option', { name: 'Fromage SA' }));
    expect(onChange).toHaveBeenCalledWith({ shared: true, companies: [] });
  });
});
