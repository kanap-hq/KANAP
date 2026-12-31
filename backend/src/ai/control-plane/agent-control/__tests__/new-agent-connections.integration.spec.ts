import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../../../data-source';
import { AiSettings } from '../../../ai-settings.entity';
import { AiAgentWorkQueueService } from '../../agent/ai-agent-work-queue.service';
import { AiAdapterConfig } from '../../providers/adapter-config.entity';
import { AiAgentControlService } from '../ai-agent-control.service';

/**
 * The connections a new agent can be created on, read from the settings of the workspace as the
 * screens store them: a complete and enabled connection is offered and accepted, any other is not.
 * Real PostgreSQL: the stored credential is a column the entity leaves out of its reads.
 */

const GLPI = { glpi_enabled: true, glpi_url: 'https://glpi.example.org', glpi_user_token_encrypted: 'v1.stored' };
const PRTG = {
  provider_kind: 'monitoring', provider_key: 'prtg', implementation: 'prtg-readonly', enabled: true, environment: 'production',
  base_url: 'https://prtg.example.org', credential_ref_json: { kind: 'encrypted', ciphertext: 'v1.stored', material_shape: 'api_token' },
};

async function run() {
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = randomUUID();
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, 'Agent connections', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenantId, `agent-connections-${tenantId.slice(0, 8)}`],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    const manager = runner.manager;
    const context = { tenantId, userId: '', manager, surface: 'internal' } as any;
    const settings = manager.getRepository(AiSettings);
    const configs = manager.getRepository(AiAdapterConfig);
    const queue = new AiAgentWorkQueueService();
    const control = new AiAgentControlService({} as any, {} as any, {} as any, {} as any, {} as any, queue);
    const create = async (agentType: 'helpdesk' | 'sre', chosen?: Record<string, unknown>) => {
      const { agent_definition: agent } = await control.createAgentDefinition(context, {
        name: `New ${agentType}`, agent_type: agentType, ...(chosen ? { provider_bindings_json: chosen } : {}),
      });
      return (agent.provider_bindings_json as any)?.[agentType === 'sre' ? 'monitoring' : 'ticketing']?.provider_key ?? null;
    };
    const byEmptyChoice: Array<[string, string | null]> = [];
    const refused = (error: any) => error.getResponse().code === 'AGENT_TICKETING_CONNECTION_MISSING';

    // GLPI, from the AI settings.
    await settings.save(settings.create({ tenant_id: tenantId, ...GLPI }));
    assert.deepEqual(await queue.configuredConnections(context, 'ticketing'), ['glpi']);
    assert.equal(await create('helpdesk'), 'glpi');
    byEmptyChoice.push(['helpdesk', await create('helpdesk', {})]);
    for (const incomplete of [{ glpi_enabled: false }, { glpi_url: null }, { glpi_user_token_encrypted: null }]) {
      await settings.update({ tenant_id: tenantId }, { ...GLPI, ...incomplete });
      assert.deepEqual(await queue.configuredConnections(context, 'ticketing'), [], JSON.stringify(incomplete));
      await assert.rejects(create('helpdesk'), refused, JSON.stringify(incomplete));
    }

    // PRTG, from the integrations. A monitoring agent without a connection is created without one.
    const prtg = await configs.save(configs.create({ tenant_id: tenantId, ...PRTG } as any) as unknown as AiAdapterConfig);
    assert.deepEqual(await queue.configuredConnections(context, 'monitoring'), ['prtg']);
    assert.equal(await create('sre'), 'prtg');
    // An empty choice is no choice: the agent takes the connection there is.
    byEmptyChoice.push(['sre', await create('sre', {})]);
    assert.deepEqual(byEmptyChoice, [['helpdesk', 'glpi'], ['sre', 'prtg']]);
    for (const incomplete of [{ enabled: false }, { base_url: null }, { credential_ref_json: null }, { credential_ref_json: { kind: 'none' } }]) {
      await configs.save(configs.merge(prtg, PRTG as any, incomplete as any));
      if ('credential_ref_json' in incomplete) await configs.update({ id: prtg.id }, incomplete as any);
      assert.deepEqual(await queue.configuredConnections(context, 'monitoring'), [], JSON.stringify(incomplete));
      assert.equal(await create('sre'), null, JSON.stringify(incomplete));
    }

    console.log('new-agent-connections.integration.spec: ok');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
}

void run().catch((error) => {
  console.error(error);
  process.exit(1);
});
