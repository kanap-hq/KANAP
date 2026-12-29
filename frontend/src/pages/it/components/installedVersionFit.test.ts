import { describe, expect, it } from 'vitest';
import { versionOfNumber } from './installedVersionFit';

const of = (typed: string, versions: Array<string | { label: string; cpe_version?: string; build_prefixes?: string[] }>) =>
  versionOfNumber(typed, versions.map((version) => (typeof version === 'string' ? { label: version } : version)))?.label;

describe('versionOfNumber', () => {
  it('finds the version a full number belongs to', () => {
    expect(of('13.2.9', ['13.3', '13.2'])).toBe('13.2');
    expect(of('16.4', ['17', '16'])).toBe('16');
    expect(of('22.04.3', ['24.04 LTS', '22.04 LTS'])).toBe('22.04 LTS');
    expect(of('9.1.3', ['9', '9.1'])).toBe('9.1');
    expect(of('10.0.17763.5329', [{ label: '2022', build_prefixes: ['10.0.20348'] }, { label: '2019', build_prefixes: ['10.0.17763'] }])).toBe('2019');
  });

  it('reads the two numbers of Java 8', () => {
    expect(of('1.8.0_402', ['21', '17', '8'])).toBe('8');
    expect(of('1.8.0_402-b06', ['21', '1.8'])).toBe('1.8');
    expect(of('1.8.0_402', ['8', '1.8'])).toBe('1.8');
    expect(of('1.8.0', ['8'])).toBeUndefined();
  });

  it('finds nothing for a version, a word, or a number that says less', () => {
    expect(of('13.2', ['13.2', '13.2.9'])).toBeUndefined();
    expect(of('2022', ['2022'])).toBeUndefined();
    expect(of('13.20.1', ['13.2'])).toBeUndefined();
    expect(of('13.2.9 beta', ['13.2'])).toBeUndefined();
    expect(of('17.2', ['16'])).toBeUndefined();
  });

  it('does not choose between two versions that start alike, or a service pack without its builds', () => {
    expect(of('22.04.3', ['22.04 LTS', '22.04 Pro'])).toBeUndefined();
    expect(of('15.6', ['15 SP5'])).toBeUndefined();
    expect(of('15.0.4316.3', [{ label: '15 SP1', build_prefixes: ['15.0'] }])).toBe('15 SP1');
  });
});
