import type { EntityManager } from 'typeorm';
import { operatingSystemLabelSql } from '../../technologies/operating-system-codes';
import type { OperatingSystemService } from '../../technologies/operating-system.service';
import { INVENTORY_LINK_SOURCE } from '../inventory.types';

/**
 * What the two inventories hold when a server is in both: Netbox its identity and its place, GLPI what
 * runs on it (`doc/architecture.md`). Read here by both sides, in SQL, `tenant` and `asset` being
 * expressions of the caller's query.
 */

/** Beyond, what GLPI said is too old to hold anything against Netbox. */
const HOLDS_DAYS = 7;

/** The inventory of GLPI is read: connected, turned on, and read to its end these last days. */
export const glpiReadSql = (tenant: string): string => `EXISTS (
  SELECT 1 FROM ai_adapter_configs c JOIN ai_settings s ON s.tenant_id = c.tenant_id AND NULLIF(btrim(s.glpi_url), '') IS NOT NULL AND s.glpi_user_token_encrypted IS NOT NULL
   WHERE c.tenant_id = ${tenant} AND c.provider_kind = 'inventory' AND c.provider_key = 'glpi' AND c.enabled
     AND (c.metadata_json->>'last_success_at')::timestamptz > now() - interval '${HOLDS_DAYS} days')`;

/** GLPI sees the server today. A server it lists no more, or a GLPI unplugged, says nothing any longer. */
export const seenByGlpiSql = (tenant: string, asset: string): string => `(EXISTS (
  SELECT 1 FROM asset_external_links g WHERE g.tenant_id = ${tenant} AND g.asset_id = ${asset} AND g.source = 'glpi' AND g.observed IS NOT NULL AND g.state = 'linked') AND ${glpiReadSql(tenant)})`;

/** The operating system of the server was written by GLPI: its link says so, whatever is connected today. */
export const systemFromGlpiSql = (tenant: string, asset: string): string => `EXISTS (
  SELECT 1 FROM asset_technologies m WHERE m.tenant_id = ${tenant} AND m.asset_id = ${asset} AND m.is_operating_system AND m.source = '${INVENTORY_LINK_SOURCE}' AND m.source_ref = 'glpi')`;

/** Netbox is read: connected, and turned on. Unplugged, it says nothing of the servers it had. */
export const netboxReadSql = (tenant: string): string => `EXISTS (
  SELECT 1 FROM ai_adapter_configs n WHERE n.tenant_id = ${tenant} AND n.provider_kind = 'inventory' AND n.provider_key = 'netbox' AND n.enabled AND n.base_url IS NOT NULL)`;

export type SystemHeldByGlpi = { asset_id: string; asset_name: string; asset_reference: string | null; external_name: string | null; netbox: string; recorded: string };

/** The servers whose operating system Netbox says otherwise and leaves to GLPI, as its last run found them. */
export async function systemsHeldByGlpi(mg: Pick<EntityManager, 'query'>, tenantId: string, systems: Pick<OperatingSystemService, 'sameBranch'>, assetId?: string): Promise<SystemHeldByGlpi[]> {
  const rows: SystemHeldByGlpi[] = await mg.query(
    `SELECT * FROM (
       SELECT a.id AS asset_id, a.name AS asset_name, a.asset_reference, l.external_name, l.message_params->>'netbox_os' AS netbox, ${operatingSystemLabelSql('a')} AS recorded
         FROM asset_external_links l JOIN assets a ON a.tenant_id = l.tenant_id AND a.id = l.asset_id
        WHERE l.tenant_id = $1 AND l.source = 'netbox' AND l.state = 'linked' AND l.message_params->>'netbox_os' IS NOT NULL AND ($2::uuid IS NULL OR a.id = $2)
          AND ${systemFromGlpiSql('$1', 'a.id')} AND ${seenByGlpiSql('$1', 'a.id')}) held
      WHERE lower(netbox) <> lower(recorded) ORDER BY lower(asset_name), asset_id`,
    [tenantId, assetId ?? null],
  );
  return rows.filter(({ netbox, recorded }) => !systems.sameBranch(netbox, recorded));
}

/** A person applied what GLPI says from its new address: the scheduled run may again (`apply_first`). */
export async function personAppliedGlpi(mg: Pick<EntityManager, 'query'>, tenantId: string): Promise<void> {
  await mg.query(
    `UPDATE ai_adapter_configs SET metadata_json = metadata_json - 'apply_first' WHERE tenant_id = $1 AND provider_kind = 'inventory' AND provider_key = 'glpi' AND metadata_json ? 'apply_first'`, [tenantId],
  );
}
