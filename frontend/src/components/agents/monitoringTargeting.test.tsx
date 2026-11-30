import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material';
import { describe, expect, it, vi } from 'vitest';
import { createAppTheme } from '../../config/ThemeContext';
import {
  MonitoringTargetingFilterBuilder,
  buildMonitoringFilter,
  monitoringTargetingPredicatesFromFilters,
  type MonitoringTargetingFilter,
} from './monitoringTargeting';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

function renderBuilder(filter: MonitoringTargetingFilter) {
  const onChange = vi.fn();
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MonitoringTargetingFilterBuilder filters={[filter]} onChange={onChange} />
    </ThemeProvider>,
  );
  return onChange;
}

const rows = (listbox: HTMLElement) => within(listbox).getAllByRole('option').map((option) => [option.textContent, option.getAttribute('aria-selected')]);

describe('MonitoringTargetingFilterBuilder multiple-choice rows', () => {
  it('reads the chosen alert statuses, lists the others after them, and sends the ones ticked', () => {
    const filter = buildMonitoringFilter('status', ['down', 'warning']);
    const onChange = renderBuilder(filter);
    const field = screen.getByRole('combobox', { name: 'settings.monitoringTargetingFields.status' });
    expect(field).toHaveTextContent('settings.monitoringStatuses.down, settings.monitoringStatuses.warning');

    fireEvent.mouseDown(field);
    const listbox = screen.getByRole('listbox');
    expect(rows(listbox)).toEqual([
      ['settings.monitoringStatuses.down', 'true'],
      ['settings.monitoringStatuses.warning', 'true'],
      ['settings.monitoringStatuses.down_partial', 'false'],
      ['settings.monitoringStatuses.unusual', 'false'],
      ['settings.monitoringStatuses.paused', 'false'],
      ['settings.monitoringStatuses.up', 'false'],
      ['settings.monitoringStatuses.unknown', 'false'],
    ]);
    fireEvent.click(within(listbox).getByRole('option', { name: 'settings.monitoringStatuses.paused' }));
    const next = onChange.mock.lastCall![0] as MonitoringTargetingFilter[];
    expect(next).toEqual([{ ...filter, value: ['down', 'warning', 'paused'] }]);
    expect(monitoringTargetingPredicatesFromFilters(next)).toEqual([{ field: 'status', operator: 'in', value: ['down', 'warning', 'paused'] }]);
  });

  it('sends the severities left once one is unticked', () => {
    const filter = buildMonitoringFilter('severity_values', ['high', 'critical']);
    const onChange = renderBuilder(filter);
    const field = screen.getByRole('combobox', { name: 'settings.monitoringTargetingFields.severity_values' });
    expect(field).toHaveTextContent('settings.monitoringSeverities.high, settings.monitoringSeverities.critical');

    fireEvent.mouseDown(field);
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'settings.monitoringSeverities.high' }));
    const next = onChange.mock.lastCall![0] as MonitoringTargetingFilter[];
    expect(next).toEqual([{ ...filter, value: ['critical'] }]);
    expect(monitoringTargetingPredicatesFromFilters(next)).toEqual([{ field: 'severity', operator: 'in', value: ['critical'] }]);
  });
});
