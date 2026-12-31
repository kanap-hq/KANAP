import { describe, expect, it } from 'vitest';
import { otherApplications, softwareRecord, softwareText } from './softwareRecord';

const GRAFANA = { id: 'a-4', reference: 'APP-4', name: 'Grafana' };
const SUPERVISION = { id: 'a-9', reference: 'APP-9', name: 'Supervision' };
const software = { id: 'tech-9', kind: 'application' as const, reference: null, name: 'Grafana Enterprise' };

describe('softwareRecord', () => {
  it('opens a technology and a utility on their own record', () => {
    expect(softwareRecord({ id: 't', reference: 'TEC-1', name: 'Tomcat' })).toMatchObject({ kind: 'technology', path: '/it/technologies/TEC-1' });
    expect(softwareRecord({ id: 'u', kind: 'utility', reference: 'UTI-2', name: '7-Zip' }, [])).toMatchObject({ path: '/it/utilities/UTI-2', others: [] });
  });

  it('names the software of an application as the application, and counts those that share it', () => {
    const one = softwareRecord(software, [GRAFANA]);
    expect(softwareText(one)).toBe('APP-4 Grafana');
    expect(one.path).toBe('/it/applications/APP-4');
    expect(otherApplications(one)).toBeUndefined();
    const shared = softwareRecord(software, [GRAFANA, SUPERVISION]);
    expect(softwareText(shared)).toBe('APP-4 Grafana +1');
    expect(otherApplications(shared)).toBe('APP-9 Supervision');
  });

  it('keeps the name of the software, without a link, when the person reads none of its applications', () => {
    expect(softwareRecord(software, [])).toEqual({ kind: 'application', reference: null, name: 'Grafana Enterprise', path: null, others: [] });
  });
});
