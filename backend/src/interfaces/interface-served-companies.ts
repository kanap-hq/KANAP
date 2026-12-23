import type { EntityManager } from 'typeorm';
import { readInterfaceInstanceCompanies } from '../interface-bindings/interface-instance-companies';
import { effectiveCompanyIdsSql } from './interface-companies';

/**
 * The companies an interface really serves, as the list, its filter and Kad read them: those its instances run for, every
 * environment together, as the map reads them for one environment. An interface none of whose instances has a usage yet
 * keeps the companies of its applications or its restriction (`interface_effective_company_ids`), which the panel shows.
 */
export async function readServedCompanyIds(mg: EntityManager, tenantId: string, ids: string[]): Promise<Map<string, string[]>> {
  if (!ids.length) return new Map();
  const instances: Array<{ id: string; interface_id: string }> = await mg.query(
    'SELECT p.id, p.interface_id FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = ANY($2::uuid[])', [tenantId, ids]);
  const companies = await readInterfaceInstanceCompanies(mg, tenantId, ids);
  const served = new Map<string, Set<string>>();
  for (const { id, interface_id } of instances) {
    const read = companies.get(id);
    if (!read) continue;
    const own = served.get(interface_id) ?? served.set(interface_id, new Set()).get(interface_id)!;
    for (const company of read.effective_company_ids) own.add(company);
  }
  const rest = ids.filter((id) => !served.has(id));
  const computed: Array<{ id: string; company_ids: string[] }> = rest.length ? await mg.query(
    `SELECT i.id, ${effectiveCompanyIdsSql('i')} AS company_ids FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, [tenantId, rest]) : [];
  return new Map([...[...served].map(([id, own]): [string, string[]] => [id, [...own]]),
    ...computed.map((row): [string, string[]] => [row.id, row.company_ids])]);
}

/** `readServedCompanyIds` by name, in the order the Companies column shows them. */
export async function readServedCompanyNames(mg: EntityManager, tenantId: string, ids: string[],
  read?: Map<string, string[]>): Promise<Map<string, string[]>> {
  const served = read ?? await readServedCompanyIds(mg, tenantId, ids);
  const named = [...new Set([...served.values()].flat())];
  const companies: Array<{ id: string; name: string }> = named.length ? await mg.query(
    'SELECT c.id, c.name FROM companies c WHERE c.tenant_id = $1 AND c.id = ANY($2::uuid[]) ORDER BY lower(c.name), c.name, c.id', [tenantId, named]) : [];
  const rank = new Map(companies.map((company, index) => [company.id, index]));
  return new Map(ids.map((id) => [id, (served.get(id) ?? []).flatMap((company) => rank.get(company) ?? [])
    .sort((a, b) => a - b).map((index) => companies[index].name)]));
}
