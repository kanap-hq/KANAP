import { describe, expect, it } from 'vitest';
import { cellChanged, initialState, reducer, refusedCells, sendableRows } from './listsState';
import type { ItOpsSettings } from '../../../services/itOpsSettings';

const settings = {
  applicationCategories: [{ code: 'analytics', label: 'Analytics', deprecated: false }],
  accessMethods: [{ code: 'web', label: 'Web', deprecated: false }],
  serverKinds: [{ code: 'vm', label: 'Virtual machine', is_physical: false, deprecated: false }],
  connectionTypes: [], subnets: [], domains: [],
  lockedCodes: {}, protectedCodes: { serverKinds: ['vm'] },
} as unknown as ItOpsSettings;

const strip = (rows: any[]) => rows.map(({ localId: _localId, ...row }) => row);

describe('IT landscape settings lists', () => {
  it('keeps every list in its stored order, the three custom lists included', () => {
    const stored = {
      ...settings,
      technologyFamilies: [{ code: 'directory', label: 'Directory and identity' }, { code: 'database', label: 'Database' }],
      connectionTypes: [{ code: 'ssh', label: 'SSH', category: 'Remote' }, { code: 'http', label: 'HTTP', category: 'Application' }],
      subnets: [{ location_id: 'b', cidr: '10.2.0.0/24' }, { location_id: 'a', cidr: '10.1.0.0/24' }],
      domains: [{ code: 'zeta', label: 'Zeta', system: false }, { code: 'workgroup', label: 'Workgroup', system: true }],
    } as unknown as ItOpsSettings;
    const state = reducer(initialState, { type: 'hydrate', payload: stored });
    expect(state.enums.technologyFamilies.map((row) => row.code)).toEqual(['directory', 'database']);
    expect(state.connectionTypes.map((row) => row.code)).toEqual(['ssh', 'http']);
    expect(state.subnets.map((row) => row.cidr)).toEqual(['10.2.0.0/24', '10.1.0.0/24']);
    expect(state.domains.map((row) => row.code)).toEqual(['zeta', 'workgroup']);
  });

  it('assigns the generated code to a new row, keeps its row id and clears the change', () => {
    let state = reducer(initialState, { type: 'hydrate', payload: settings });
    const draft = [...state.enums.accessMethods, { code: '', label: 'Kiosk', deprecated: false, localId: 'new' }];
    state = reducer(state, { type: 'setList', id: 'accessMethods', items: draft });
    expect(state.dirty.accessMethods).toBe(true);
    const saved = { ...settings, accessMethods: [{ code: 'web', label: 'Web', deprecated: false }, { code: 'kiosk', label: 'Kiosk', deprecated: false }] } as ItOpsSettings;
    state = reducer(state, { type: 'saved', id: 'accessMethods', sent: draft, saved });
    expect(state.enums.accessMethods.map((row) => [row.code, row.label, row.localId])).toEqual([['web', 'Web', draft[0].localId], ['kiosk', 'Kiosk', 'new']]);
    expect(state.dirty.accessMethods).toBe(false);
    expect(state.baseline).toBe(saved);
  });

  it('keeps a rename made during the save, learns the generated code and stays changed', () => {
    let state = reducer(initialState, { type: 'hydrate', payload: settings });
    const draft = [...state.enums.accessMethods, { code: '', label: 'Kiosk', deprecated: false, localId: 'new' }];
    state = reducer(state, { type: 'setList', id: 'accessMethods', items: draft });
    // The person renames the row while the request is on its way.
    state = reducer(state, { type: 'setList', id: 'accessMethods', items: [draft[0], { ...draft[1], label: 'Kiosk terminal' }] });
    const saved = { ...settings, accessMethods: [{ code: 'web', label: 'Web', deprecated: false }, { code: 'kiosk', label: 'Kiosk', deprecated: false }] } as ItOpsSettings;
    state = reducer(state, { type: 'saved', id: 'accessMethods', sent: draft, saved });
    expect(state.enums.accessMethods[1]).toMatchObject({ code: 'kiosk', label: 'Kiosk terminal', localId: 'new' });
    expect(state.dirty.accessMethods).toBe(true);
  });

  it('matches a new row by the name it was sent with, wherever the server puts it', () => {
    let state = reducer(initialState, { type: 'hydrate', payload: settings });
    const draft = [...state.enums.serverKinds, { code: '', label: ' Rack server ', deprecated: false, localId: 'new' }];
    state = reducer(state, { type: 'setList', id: 'serverKinds', items: draft });
    // The server puts a protected value it adds back after the rows sent.
    const saved = { ...settings, serverKinds: [{ code: 'vm', label: 'Virtual machine' }, { code: 'rack_server', label: 'Rack server' }, { code: 'other', label: 'Other' }] } as unknown as ItOpsSettings;
    state = reducer(state, { type: 'saved', id: 'serverKinds', sent: draft, saved });
    expect(state.enums.serverKinds[1]).toMatchObject({ code: 'rack_server', label: 'Rack server', localId: 'new' });
  });

  it('does not touch the other lists when one list is saved', () => {
    let state = reducer(initialState, { type: 'hydrate', payload: settings });
    const categories = [...state.enums.applicationCategories, { code: '', label: 'Draft category', deprecated: false, localId: 'c' }];
    state = reducer(state, { type: 'setList', id: 'applicationCategories', items: categories });
    state = reducer(state, { type: 'saved', id: 'accessMethods', sent: state.enums.accessMethods, saved: settings });
    expect(state.enums.applicationCategories[1].label).toBe('Draft category');
    expect(state.dirty.applicationCategories).toBe(true);
  });

  it('never sends a blank added row, and shows the stored rows again after a refusal', () => {
    let state = reducer(initialState, { type: 'hydrate', payload: settings });
    const withBlank = [...state.enums.accessMethods, { code: '', label: '  ', deprecated: false, localId: 'blank' }];
    state = reducer(state, { type: 'setList', id: 'accessMethods', items: withBlank });
    expect(strip(sendableRows(state, 'accessMethods'))).toEqual(settings.accessMethods);
    state = reducer(state, { type: 'setList', id: 'accessMethods', items: [{ ...withBlank[0], label: 'Browser' }, withBlank[1]] });
    state = reducer(state, { type: 'revertList', id: 'accessMethods' });
    expect(strip(state.enums.accessMethods)).toEqual(settings.accessMethods);
    expect(state.dirty.accessMethods).toBe(false);
  });

  it('detects a physical flag change as a modification', () => {
    let state = reducer(initialState, { type: 'hydrate', payload: settings });
    state = reducer(state, { type: 'setList', id: 'serverKinds', items: state.enums.serverKinds.map((row) => ({ ...row, is_physical: true })) });
    expect(state.dirty.serverKinds).toBe(true);
  });
});

describe('IT landscape settings lists with columns of their own', () => {
  const zones = {
    ...settings,
    adminZones: [
      { code: 'zone_b', label: 'Zone B', deprecated: false, admin_group: 'Domain admins' },
      { code: 'zone_a', label: 'Zone A', deprecated: false },
    ],
    businessCriticalityLevels: [
      { code: 'critical', label: 'Critical', description: 'At most four hours', rank: 2, maxMtdMinutes: 240 },
      { code: 'high', label: 'High', description: '', rank: 1, maxMtdMinutes: null },
    ],
  } as unknown as ItOpsSettings;

  it('marks an attribute change of a zone as a modification, and its undoing as none', () => {
    let state = reducer(initialState, { type: 'hydrate', payload: zones });
    expect(state.enums.adminZones.map((row: any) => [row.code, row.admin_group ?? null])).toEqual([['zone_b', 'Domain admins'], ['zone_a', null]]);
    state = reducer(state, { type: 'setList', id: 'adminZones', items: state.enums.adminZones.map((row) => ({ ...row, description: 'Identity core' })) });
    expect(state.dirty.adminZones).toBe(true);
    state = reducer(state, { type: 'setList', id: 'adminZones', items: state.enums.adminZones.map(({ description: _d, ...row }: any) => row) });
    expect(state.dirty.adminZones).toBe(false);
  });

  it('keeps the stored order of the zones and the levels, and shows it again after a refusal', () => {
    let state = reducer(initialState, { type: 'hydrate', payload: zones });
    expect(state.enums.adminZones.map((row) => row.label)).toEqual(['Zone B', 'Zone A']);
    expect(state.enums.businessCriticalityLevels.map((row) => row.code)).toEqual(['critical', 'high']);
    state = reducer(state, { type: 'setList', id: 'adminZones', items: [state.enums.adminZones[1], state.enums.adminZones[0]] });
    expect(state.dirty.adminZones).toBe(true);
    state = reducer(state, { type: 'revertList', id: 'adminZones' });
    expect(state.dirty.adminZones).toBe(false);
    expect(state.enums.adminZones.map((row) => row.label)).toEqual(['Zone B', 'Zone A']);
  });

  it('puts a refused order back and keeps a description typed during the save, unless the list was ordered again since', () => {
    let state = reducer(initialState, { type: 'hydrate', payload: zones });
    const [zoneB, zoneA] = state.enums.adminZones;
    state = reducer(state, { type: 'setList', id: 'adminZones', items: [zoneA, zoneB] });
    const sent = sendableRows(state, 'adminZones');
    state = reducer(state, { type: 'setList', id: 'adminZones', items: [{ ...zoneA, description: 'Identity core' }, zoneB] });
    const typedSince = state;
    state = reducer(state, { type: 'refused', id: 'adminZones', sent });
    expect(state.enums.adminZones.map((row: any) => [row.code, row.description])).toEqual([['zone_b', undefined], ['zone_a', 'Identity core']]);
    expect(state.dirty.adminZones).toBe(true);
    expect(strip(sendableRows(state, 'adminZones'))).toEqual([zones.adminZones[0], { ...zones.adminZones[1], description: 'Identity core' }]);

    expect(typedSince.dirty.adminZones).toBe(true);

    // Ordered again since the send: the newer order stays.
    const three = { ...zones, adminZones: [...zones.adminZones, { code: 'zone_c', label: 'Zone C', deprecated: false }] } as unknown as ItOpsSettings;
    let again = reducer(initialState, { type: 'hydrate', payload: three });
    const [b, a, c] = again.enums.adminZones;
    again = reducer(again, { type: 'setList', id: 'adminZones', items: [a, b, c] });
    const sentThree = sendableRows(again, 'adminZones');
    again = reducer(again, { type: 'setList', id: 'adminZones', items: [a, c, b] });
    again = reducer(again, { type: 'refused', id: 'adminZones', sent: sentThree });
    expect(again.enums.adminZones.map((row) => row.code)).toEqual(['zone_a', 'zone_c', 'zone_b']);
  });

  it('marks a changed maximum downtime as a modification', () => {
    let state = reducer(initialState, { type: 'hydrate', payload: zones });
    state = reducer(state, { type: 'setList', id: 'businessCriticalityLevels', items: state.enums.businessCriticalityLevels.map((row: any) => (row.code === 'high' ? { ...row, maxMtdMinutes: 1440 } : row)) });
    expect(state.dirty.businessCriticalityLevels).toBe(true);
    expect(state.dirty.adminZones).toBeFalsy();
  });
});

describe('IT landscape settings lists after a refused save', () => {
  const stored = {
    ...settings,
    subnets: [
      { location_id: 'a', cidr: '10.1.0.0/24', vlan_number: 20, network_zone: 'lan', description: 'Office', deprecated: false },
      { location_id: 'a', cidr: '10.2.0.0/24', vlan_number: 30, network_zone: 'lan', description: 'Lab', deprecated: false },
    ],
  } as unknown as ItOpsSettings;
  const hydrated = () => reducer(initialState, { type: 'hydrate', payload: stored });

  it('shows the stored list again when nothing changed since the save was sent', () => {
    let state = hydrated();
    state = reducer(state, { type: 'setList', id: 'subnets', items: state.subnets.map((row, i) => (i === 0 ? { ...row, cidr: '10.3.0.0/24' } : row)) });
    const sent = sendableRows(state, 'subnets');
    state = reducer(state, { type: 'refused', id: 'subnets', sent });
    expect(strip(state.subnets)).toEqual(stored.subnets);
    expect(state.dirty.subnets).toBe(false);
  });

  it('puts back the cells that still show what was sent, and keeps those changed since', () => {
    let state = hydrated();
    state = reducer(state, { type: 'setList', id: 'subnets', items: state.subnets.map((row, i) => (i === 0 ? { ...row, cidr: '10.3.0.0/24' } : row)) });
    const sent = sendableRows(state, 'subnets');
    state = reducer(state, { type: 'setList', id: 'subnets', items: state.subnets.map((row, i) => (i === 0 ? { ...row, vlan_number: 125 } : row)) });
    state = reducer(state, { type: 'refused', id: 'subnets', sent });
    expect(strip(state.subnets)).toEqual([{ ...stored.subnets[0], vlan_number: 125 }, stored.subnets[1]]);
    expect(state.dirty.subnets).toBe(true);
  });

  it('drops a row the refused save added, unless changed since, and keeps a row added since', () => {
    let state = hydrated();
    const added = [{ localId: 'new-1', location_id: 'a', cidr: '10.4.0.0/24' }, { localId: 'new-2', location_id: 'a', cidr: '10.5.0.0/24' }];
    state = reducer(state, { type: 'setList', id: 'subnets', items: [...state.subnets, ...added] });
    const sent = sendableRows(state, 'subnets');
    const later = { localId: 'new-3', location_id: 'a', cidr: '10.6.0.0/24' };
    state = reducer(state, { type: 'setList', id: 'subnets', items: [...state.subnets.map((row) => (row.localId === 'new-2' ? { ...row, vlan_number: 50 } : row)), later] });
    state = reducer(state, { type: 'refused', id: 'subnets', sent });
    expect(state.subnets.map((row: any) => row.cidr)).toEqual(['10.1.0.0/24', '10.2.0.0/24', '10.5.0.0/24', '10.6.0.0/24']);
  });

  it('brings back a row the refused save removed, where it was, and leaves out a row removed since', () => {
    let state = hydrated();
    const [first, second] = state.subnets;
    state = reducer(state, { type: 'setList', id: 'subnets', items: [second] });
    const sent = sendableRows(state, 'subnets');
    state = reducer(state, { type: 'setList', id: 'subnets', items: [{ ...second, description: 'Lab 2' }, { localId: 'new-1', location_id: 'a', cidr: '10.7.0.0/24' }] });
    state = reducer(state, { type: 'refused', id: 'subnets', sent });
    expect(state.subnets.map((row: any) => [row.cidr, row.description])).toEqual([['10.1.0.0/24', 'Office'], ['10.2.0.0/24', 'Lab 2'], ['10.7.0.0/24', undefined]]);
    expect(state.subnets[0].localId).toBe(first.localId);

    let other = hydrated();
    other = reducer(other, { type: 'setList', id: 'subnets', items: other.subnets.map((row, i) => (i === 0 ? { ...row, cidr: '10.3.0.0/24' } : row)) });
    const sentOther = sendableRows(other, 'subnets');
    other = reducer(other, { type: 'setList', id: 'subnets', items: [other.subnets[0]] });
    other = reducer(other, { type: 'refused', id: 'subnets', sent: sentOther });
    expect(strip(other.subnets)).toEqual([stored.subnets[0]]);
  });

  it('puts back the values stored by the last save, when the list was changed while that save was on its way', () => {
    let state = hydrated();
    state = reducer(state, { type: 'setList', id: 'subnets', items: state.subnets.map((row, i) => (i === 0 ? { ...row, description: 'Office 2' } : row)) });
    const firstSent = sendableRows(state, 'subnets');
    state = reducer(state, { type: 'setList', id: 'subnets', items: state.subnets.map((row, i) => (i === 1 ? { ...row, description: 'Lab 2' } : row)) });
    const saved = { ...stored, subnets: [{ ...stored.subnets[0], description: 'Office 2' }, stored.subnets[1]] } as unknown as ItOpsSettings;
    state = reducer(state, { type: 'saved', id: 'subnets', sent: firstSent, saved });
    const secondSent = sendableRows(state, 'subnets');
    state = reducer(state, { type: 'setList', id: 'subnets', items: state.subnets.map((row, i) => (i === 0 ? { ...row, vlan_number: 21 } : row)) });
    state = reducer(state, { type: 'refused', id: 'subnets', sent: secondSent });
    expect(strip(state.subnets)).toEqual([{ ...saved.subnets[0], vlan_number: 21 }, saved.subnets[1]]);
  });
});

describe('IT landscape settings lists: a refused translated text', () => {
  const translatedBoth = {
    ...settings,
    adminZones: [{ code: 'zone_a', label: 'Zone', description: 'Desc', deprecated: false, translations: { fr: { label: 'Zone FR', description: 'Desc FR' } } }],
  } as unknown as ItOpsSettings;

  it('puts back the translation of the refused description and leaves the name typed since', () => {
    let state = reducer(initialState, { type: 'hydrate', payload: translatedBoth });
    const [zone] = state.enums.adminZones as any[];
    const retyped = { ...zone, description: 'Noyau', translations: { fr: { label: 'Zone FR' } } };
    state = reducer(state, { type: 'setList', id: 'adminZones', items: [retyped] });
    const sent = sendableRows(state, 'adminZones');
    // The name retyped during the send: its own translation goes.
    state = reducer(state, { type: 'setList', id: 'adminZones', items: [{ ...retyped, label: 'Zone Y', translations: undefined }] });
    state = reducer(state, { type: 'refused', id: 'adminZones', sent });
    expect(strip(state.enums.adminZones)).toEqual([{ code: 'zone_a', label: 'Zone Y', description: 'Desc', deprecated: false, translations: { fr: { description: 'Desc FR' } } }]);
  });

  it('puts back the translation of the refused name and leaves the description typed since', () => {
    let state = reducer(initialState, { type: 'hydrate', payload: translatedBoth });
    const [zone] = state.enums.adminZones as any[];
    const renamed = { ...zone, label: 'Zone N', translations: { fr: { description: 'Desc FR' } } };
    state = reducer(state, { type: 'setList', id: 'adminZones', items: [renamed] });
    const sent = sendableRows(state, 'adminZones');
    state = reducer(state, { type: 'setList', id: 'adminZones', items: [{ ...renamed, description: 'D', translations: undefined }] });
    state = reducer(state, { type: 'refused', id: 'adminZones', sent });
    expect(strip(state.enums.adminZones)).toEqual([{ code: 'zone_a', label: 'Zone', description: 'D', deprecated: false, translations: { fr: { label: 'Zone FR' } } }]);
  });
});

describe('IT landscape settings lists: the cells of a refused translated text', () => {
  const translated = {
    ...settings,
    adminZones: [{ code: 'zone_a', label: 'Zone A', description: 'Core', deprecated: false, translations: { fr: { label: 'Zone A (fr)', description: 'Cœur' } } }],
  } as unknown as ItOpsSettings;

  it('gives a retyped description, whose translation goes, to the description and never to the name', () => {
    let state = reducer(initialState, { type: 'hydrate', payload: translated });
    const [zone] = state.enums.adminZones as any[];
    const retyped = { ...zone, description: 'Noyau', translations: { fr: { label: 'Zone A (fr)' } } };
    state = reducer(state, { type: 'setList', id: 'adminZones', items: [retyped] });
    const sent = sendableRows(state, 'adminZones');
    const cells = refusedCells(state, 'adminZones', sent);
    expect([...new Set(cells.map((one) => one.column))]).toEqual(['description']);
    const keys = cells.map((one) => one.key);
    // The name retyped since changes no key of the description's cell; the description retyped does.
    const renamed = { ...retyped, label: 'Zone Alpha', translations: {} };
    expect(cellChanged(retyped, renamed, keys, 'description')).toBe(false);
    expect(cellChanged(retyped, { ...retyped, description: 'Noyau 2' }, keys, 'description')).toBe(true);
  });
});
