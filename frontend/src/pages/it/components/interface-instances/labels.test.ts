import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '../../../../i18n';
import { legText } from './labels';

describe('Name of a leg among the others', () => {
  beforeEach(async () => { await i18n.changeLanguage('en'); });
  const text = (leg: Partial<Parameters<typeof legText>[1]>) => legText(i18n.t, { leg_type: 'direct', job_name: null, ...leg });

  it('names a direct transfer by its two ends: several can share a target', () => {
    expect(text({ source_name: 'SAP', target_name: 'CRM' })).toBe('SAP → CRM');
    expect(text({ source_name: 'HR', target_name: 'CRM', flow_label: 'Results' })).toBe('HR → CRM · Results');
    expect(text({})).toBe('Direct');
  });

  it('names any other leg by its application, then its label or its type', () => {
    expect(text({ leg_type: 'extract', source_name: 'SAP' })).toBe('SAP · Extract');
    expect(text({ leg_type: 'load', target_name: 'CRM', flow_label: 'Orders' })).toBe('CRM · Orders');
    expect(text({ leg_type: 'transform', job_name: 'Night job' })).toBe('Night job');
  });
});
