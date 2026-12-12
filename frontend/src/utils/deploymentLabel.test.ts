import { describe, expect, it } from 'vitest';
import { deploymentLabel, deploymentLabelFull } from './deploymentLabel';

const t = (key: string) => ({
  'it:enums.environment.prod': 'Prod',
  'it:components.deploymentLabel.allCompanies': 'all companies',
}[key] ?? key);

const company = (name: string) => ({ id: name, name });

describe('deploymentLabel', () => {
  it('is the environment alone for the only deployment of its environment', () => {
    expect(deploymentLabel(t, { environment: 'prod', name: 'Europe', companies: [company('A')], alone: true }))
      .toEqual({ text: 'Prod', full: null });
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
