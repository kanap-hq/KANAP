import { describe, expect, it } from 'vitest';
import { deploymentLabel, deploymentLabelFull, deploymentLabelNamesMore } from './deploymentLabel';

const t = (key: string) => ({
  'it:enums.environment.prod': 'Prod',
  'it:components.deploymentLabel.allCompanies': 'all companies',
}[key] ?? key);

const company = (name: string) => ({ id: name, name });

describe('deploymentLabel', () => {
  it('leaves out the companies of the only deployment of its environment, never its name', () => {
    expect(deploymentLabel(t, { environment: 'prod', name: 'Europe', companies: [company('A')], alone: true }))
      .toEqual({ text: 'Prod · Europe', full: null });
    expect(deploymentLabel(t, { environment: 'prod', name: null, companies: [company('A')], alone: true }))
      .toEqual({ text: 'Prod', full: null });
  });

  it('says more than the environment when several share it or a name was entered', () => {
    expect(deploymentLabelNamesMore({ name: 'Europe', alone: true })).toBe(true);
    expect(deploymentLabelNamesMore({ name: null, alone: false })).toBe(true);
    expect(deploymentLabelNamesMore({ name: ' ', alone: true })).toBe(false);
    expect(deploymentLabelNamesMore(null)).toBe(false);
  });

  it('names the environment, the name and the companies by name', () => {
    expect(deploymentLabel(t, { environment: 'prod', name: 'Europe', companies: [company('Kaasmeester BV'), company('Fromage & Co SA')], alone: false }))
      .toEqual({ text: 'Prod · Europe · Fromage & Co SA, Kaasmeester BV', full: null });
  });

  it('says all companies for a shared deployment', () => {
    expect(deploymentLabel(t, { environment: 'prod', name: null, companies: [], shared: true, alone: false }).text)
      .toBe('Prod · all companies');
  });

  it('keeps two companies and +n beyond, the whole label apart', () => {
    const label = deploymentLabel(t, { environment: 'prod', companies: ['D', 'B', 'A', 'C'].map(company), alone: false });
    expect(label).toEqual({ text: 'Prod · A, B +2', full: 'Prod · A, B, C, D' });
    expect(deploymentLabelFull(t, { environment: 'prod', companies: ['D', 'B', 'A', 'C'].map(company), alone: false })).toBe('Prod · A, B, C, D');
  });

  it('leaves the companies out when they are withheld', () => {
    expect(deploymentLabel(t, { environment: 'prod', name: 'Europe', companies: null, alone: false }).text).toBe('Prod · Europe');
  });

  it('takes the environment as the screen writes it', () => {
    expect(deploymentLabel(t, { environment: 'prod', alone: true }, 'Production').text).toBe('Production');
  });
});
