import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../data-source';
import { Tenant } from '../../tenants/tenant.entity';
import { Location } from '../../locations/location.entity';
import { ItOpsSettings, ItOpsSettingsService } from '../it-ops-settings.service';

/**
 * A refused save of a list says why with a code and its parameters (the screens translate the
 * code), and keeps the English sentence as its message. A built-in row (a lifecycle status, a
 * system domain) sent changed is refused; sent as read, it passes. One connection, rows of the
 * spec's own workspace only, removed at the end.
 */
async function main() {
  await dataSource.initialize();
  const tenantId = randomUUID();
  const locationId = randomUUID();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  const settings = new ItOpsSettingsService(runner.manager.getRepository(Tenant), runner.manager.getRepository(Location), { log: async () => undefined } as any);
  const read = () => settings.getSettings(tenantId, { manager: runner.manager });
  const save = (patch: Record<string, unknown>) => settings.updateSettings(tenantId, patch as Partial<ItOpsSettings>, { manager: runner.manager });
  const refusal = async (patch: Record<string, unknown>, code: string, params: Record<string, unknown> = {}, what = code) => {
    const error = await save(patch).then(() => null, (caught: unknown) => caught as any);
    assert.ok(error, `${what}: the save is refused`);
    const body = typeof error.getResponse === 'function' ? error.getResponse() : null;
    assert.equal(body?.code, code, `${what}: refused with the code ${code} (${error.message})`);
    assert.ok(typeof body?.message === 'string' && body.message.length > 0, `${what}: the English sentence stays the message`);
    for (const [key, value] of Object.entries(params)) assert.equal(String(body?.params?.[key]), String(value), `${what}: params.${key}`);
  };
  try {
    await runner.query(`INSERT INTO tenants(id, slug, name, metadata) VALUES ($1, $2, 'Settings refusals test', '{}'::jsonb)`, [tenantId, `settings-refusals-${tenantId}`]);
    await runner.query(`SELECT set_config('app.current_tenant', $1, false)`, [tenantId]);
    await runner.query(`INSERT INTO locations(id, tenant_id, name, hosting_type, location_reference) VALUES ($1, $2, 'Site', 'on_prem', 'LOC-R')`, [locationId, tenantId]);
    const start = await read();
    const subnet = (extra: Record<string, unknown>) => ({ subnets: [{ location_id: locationId, cidr: '10.1.0.0/24', network_zone: 'lan', ...extra }] });

    // Names of a list.
    await refusal({ connectionTypes: [...start.connectionTypes, { label: '' }] }, 'catalog_name_required');
    await refusal({ connectionTypes: [...start.connectionTypes, { label: 'x'.repeat(201) }] }, 'catalog_name_too_long', { max: 200 });
    await refusal({ adminZones: [...start.adminZones, { label: start.adminZones[0].label.toUpperCase() }] }, 'catalog_name_conflict', { other: start.adminZones[0].label });
    await refusal({ accessMethods: [...start.accessMethods, { label: 'Web, mobile' }] }, 'catalog_name_comma', { value: 'Web, mobile' });
    await refusal({ domains: [...start.domains, { code: 'Bad Code', label: 'Corp' }] }, 'catalog_code_invalid', { value: 'Bad Code' });
    await refusal({ domains: [...start.domains, { code: 'corp', label: 'Corp' }, { code: 'corp', label: 'Corp 2' }] }, 'catalog_code_twice', { value: 'corp' });
    await refusal({ adminZones: [{ ...start.adminZones[0], translations: { fr: { label: 'y'.repeat(201) } } }] }, 'catalog_translation_too_long', { max: 200 });
    await refusal({ connectionTypes: 'nope' }, 'catalog_list_expected');

    // The own columns of the lists.
    await refusal({ domains: [...start.domains, { label: 'Corp', forest: 'f'.repeat(201) }] }, 'catalog_text_too_long', { field: 'forest', max: 200 });
    await refusal({ domains: [...start.domains, { label: 'Corp', account_count: -1 }] }, 'catalog_count_invalid', { field: 'account_count' });
    await refusal({ domains: [...start.domains, { label: 'Corp', trusts: 'all' }] }, 'domain_trusts_invalid');
    await refusal({ domains: [...start.domains, { code: 'corp', label: 'Corp' }, { code: 'lab', label: 'Lab', trusts: [{ domain: 'corp', direction: 'sideways' }] }] }, 'domain_trust_direction_invalid', { value: 'sideways' });
    await refusal({ adminZones: [{ ...start.adminZones[0], admin_group: 'g'.repeat(201) }] }, 'catalog_text_too_long', { field: 'admin_group', max: 200 });
    await refusal({ adminZones: [{ ...start.adminZones[0], description: 'd'.repeat(2001) }] }, 'catalog_text_too_long', { field: 'description', max: 2000 });

    // Subnets.
    await refusal(subnet({ cidr: '10.1.0/24' }), 'subnet_cidr_invalid', { value: '10.1.0/24' }, 'a CIDR without its fourth octet');
    await refusal(subnet({ cidr: '10.1.0.300/24' }), 'subnet_cidr_invalid', { value: '10.1.0.300/24' }, 'a CIDR with an octet over 255');
    await refusal(subnet({ cidr: '10.1.0.0/33' }), 'subnet_cidr_invalid', { value: '10.1.0.0/33' }, 'a CIDR with a prefix over 32');
    await refusal(subnet({ location_id: '' }), 'subnet_location_required');
    await refusal(subnet({ location_id: randomUUID() }), 'subnet_location_invalid');
    await refusal(subnet({ network_zone: 'nowhere' }), 'subnet_zone_invalid', { value: 'nowhere', cidr: '10.1.0.0/24' });
    await refusal(subnet({ vlan_number: 5000 }), 'subnet_vlan_invalid', { cidr: '10.1.0.0/24' });
    await refusal({ subnets: [...subnet({ vlan_number: 20 }).subnets, { location_id: locationId, cidr: '10.2.0.0/24', network_zone: 'lan', vlan_number: 20 }] }, 'subnet_vlan_taken', { vlan: 20, other: '10.1.0.0/24' });

    // The classification catalogs.
    const levels = start.businessCriticalityLevels;
    await refusal({ businessCriticalityLevels: [] }, 'classification_size_invalid', { max: 100 });
    await refusal({ businessCriticalityLevels: levels.map((row) => ({ ...row, deprecated: true })) }, 'classification_offered_required');
    await refusal({ businessCriticalityLevels: [...levels, { label: 'Vital', description: 'e'.repeat(4001) }] }, 'classification_level_invalid');
    await refusal({ businessCriticalityLevels: [...levels, { label: 'Vital', description: '', maxMtdMinutes: 0 }] }, 'duration_invalid', { field: 'maxMtdMinutes' });

    // Built-in rows: sent as read they pass, sent changed they are refused.
    const lifecycle = start.lifecycleStates;
    await save({ lifecycleStates: lifecycle });
    await save({ lifecycleStates: [...lifecycle, { label: 'Pilot' }] });
    await refusal({ lifecycleStates: lifecycle.map((row) => (row.code === 'active' ? { ...row, label: 'Live' } : row)) }, 'catalog_value_locked', { value: 'Active' }, 'a renamed lifecycle status');
    await refusal({ lifecycleStates: lifecycle.map((row) => (row.code === 'retired' ? { ...row, deprecated: true } : row)) }, 'catalog_value_locked', { value: 'Retired' }, 'a lifecycle status no longer offered');
    await refusal({ lifecycleStates: lifecycle.map((row) => (row.code === 'proposed' ? { ...row, translations: { fr: { label: 'Envisagé' } } } : row)) }, 'catalog_value_locked', { value: 'Proposed' }, 'a translated lifecycle status');
    const domains = start.domains;
    await save({ domains });
    await save({ domains: [...domains, { label: 'Corp' }] });
    await refusal({ domains: domains.map((row) => (row.code === 'workgroup' ? { ...row, deprecated: true } : row)) }, 'catalog_value_locked', { value: 'Workgroup' }, 'a system domain no longer offered');
    await refusal({ domains: domains.map((row) => (row.code === 'n-a' ? { ...row, label: 'None' } : row)) }, 'catalog_value_locked', { value: 'N/A' }, 'a renamed system domain');
    await refusal({ domains: domains.map((row) => (row.code === 'n-a' ? { ...row, forest: 'corp.example' } : row)) }, 'catalog_value_locked', { value: 'N/A' }, 'a system domain given a forest');
    const stored = await read();
    assert.deepEqual(stored.lifecycleStates.slice(0, 4), lifecycle.slice(0, 4), 'the built-in statuses are unchanged');
    assert.ok(stored.lifecycleStates.some((row) => row.label === 'Pilot'), 'a status added beside the built-in ones is saved');
    assert.deepEqual(stored.domains.filter((row) => row.system), domains.filter((row) => row.system), 'the system domains are unchanged');
    console.log('PASS: every refused list save is coded; a built-in row is refused changed and accepted as read');
  } finally {
    await runner.query(`SELECT set_config('app.current_tenant', $1, false)`, [tenantId]).catch(() => undefined);
    for (const sql of ['DELETE FROM locations WHERE tenant_id = $1', 'DELETE FROM audit_log WHERE tenant_id = $1', 'DELETE FROM tenants WHERE id = $1']) {
      await runner.query(sql, [tenantId]).catch(() => undefined);
    }
    await runner.release().catch(() => undefined);
    await dataSource.destroy();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
