import * as assert from 'node:assert/strict';
import { AiPolicyService } from '../../../ai-policy.service';
import { sreAgentDefaults, helpdeskAgentDefaults } from '../../agent/agent-definition-defaults';
import { AiAgentTargetState } from '../../entities/ai-agent-target-state.entity';
import { AiAgentWorkItem } from '../../entities/ai-agent-work-item.entity';
import { AiAgentControlService } from '../ai-agent-control.service';

/**
 * A run a person starts by hand: at the Contributor level on agents, only on what the agent
 * watches; at the Admin level, on anything. A refusal says the same thing for a ticket out of the
 * targeting and one that does not exist, and leaves no work item, no run and no model call.
 */

const TENANT = 'tenant-1';
const STARTED = new Error('the run started');

function definition(type: 'helpdesk' | 'sre', scope: Record<string, unknown>) {
  const defaults = type === 'sre'
    ? sreAgentDefaults({ monitoringProviderKey: 'prtg' })
    : helpdeskAgentDefaults({ ticketingProviderKey: 'glpi' });
  return { ...defaults, id: 'agent-1', tenant_id: TENANT, agent_key: 'agent', agent_type: type, status: 'enabled', scope_policy_json: { targeting: { predicates: [] }, ...scope } };
}

function harness(agent: Record<string, any>, level: 'contributor' | 'admin') {
  const calls: string[] = [];
  const manager = {
    getRepository: (entity: unknown) => ({
      findOne: async () => {
        if (entity === AiAgentWorkItem) {
          return { id: 'item-1', source_provider_kind: 'ticketing', source_provider_key: 'glpi', source_object_type: 'ticket', source_object_ref: '7', agent_definition_id: agent.id };
        }
        return entity === AiAgentTargetState ? null : agent;
      },
    }),
  };
  const tickets: Record<string, any> = {
    4: { id: '4', title: 'Printer', status: 'new' },
    7: { id: '7', title: 'Salary review', status: 'closed' },
  };
  const alerts: Record<string, any> = {
    10: { id: '10', status: 'down', deviceName: 'srv-1' },
    11: { id: '11', status: 'up', deviceName: 'srv-2' },
  };
  const read = (rows: Record<string, any>, id: string) => (rows[id]
    ? { ok: true, data: rows[id], evidence: [] }
    : { ok: false, errorCode: 'not_found', message: `Nothing at ${id}.`, retryable: false });
  const providers = {
    getApplicability: async () => ({ available: true }),
    ticketing: async () => ({ getTicket: async (_: unknown, input: { ticketId: string }) => read(tickets, input.ticketId) }),
    monitoring: async () => ({ getAlert: async (_: unknown, input: { alertId: string }) => read(alerts, input.alertId) }),
  };
  const started = (name: string) => async () => { calls.push(name); throw STARTED; };
  const queue = {
    assertHelpdeskTicketingDefinitionRunnable: () => undefined,
    assertSreMonitoringDefinitionRunnable: () => undefined,
    enqueueTicketingScopedTicket: started('enqueue'),
    enqueueMonitoringScopedAlert: started('enqueue'),
    acquireWorkItem: started('acquire'),
  };
  const policy = Object.assign(Object.create(AiPolicyService.prototype), {
    getEffectivePermissionStateOrNull: async () => ({ isAdmin: false, permissions: new Map([['ai_agents', level]]) }),
  });
  const control = new (AiAgentControlService as any)(
    {}, {}, { execute: started('dispatch') }, {}, providers, queue,
    undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
    { reserveRun: started('quota') }, undefined, undefined, undefined, policy,
  ) as AiAgentControlService;
  const context = { tenantId: TENANT, userId: 'user-1', manager } as any;
  const outcome = async (run: Promise<unknown>) => {
    const error: any = await run.then(() => assert.fail('a run always ends in an error here'), (caught) => caught);
    return error === STARTED ? 'started' : { body: error.getResponse?.() ?? String(error), calls: calls.splice(0) };
  };
  return {
    ticket: (id: string) => outcome(control.runTicketingTriageByHand(context, { provider_key: 'glpi', target_key: id, agent_definition_id: agent.id })),
    queued: () => outcome(control.runTicketingTriageByHand(context, { work_item_id: 'item-1' })),
    polled: () => outcome(control.runTicketingTriage(context, { work_item_id: 'item-1' })),
    alert: (id: string) => outcome(control.runMonitoringDiagnosisByHand(context, { agent_definition_id: agent.id, alert_id: id })),
  };
}

async function run() {
  const newTickets = { targeting: { predicates: [{ field: 'status', operator: 'in', value: ['new'] }] } };
  const contributor = harness(definition('helpdesk', newTickets), 'contributor');
  assert.equal(await contributor.ticket('4'), 'started', 'a watched ticket runs');
  const outside: any = await harness(definition('helpdesk', newTickets), 'contributor').ticket('7');
  assert.equal(outside.body.code, 'AGENT_TICKET_NOT_WATCHED');
  assert.deepEqual(outside.calls, [], 'nothing is queued, dispatched or reserved');
  assert.ok(!JSON.stringify(outside.body).includes('Salary'), 'nothing of the ticket is told');
  assert.deepEqual(await harness(definition('helpdesk', newTickets), 'contributor').ticket('999'), outside, 'an unknown ticket gets the same answer');
  assert.deepEqual(await harness(definition('helpdesk', newTickets), 'contributor').queued(), outside, 'a queued item follows the same rule by hand');

  assert.equal(await harness(definition('helpdesk', newTickets), 'contributor').polled(), 'started', 'the poller is unchanged');
  assert.equal(await harness(definition('helpdesk', newTickets), 'admin').ticket('7'), 'started', 'an agent administrator names any ticket');
  assert.equal(await harness(definition('helpdesk', {}), 'contributor').ticket('7'), 'started', 'an agent without a filter watches every ticket');

  const downAlerts = { targeting: { predicates: [{ field: 'status', operator: 'in', value: ['down'] }] } };
  assert.equal(await harness(definition('sre', downAlerts), 'contributor').alert('10'), 'started');
  const alert: any = await harness(definition('sre', downAlerts), 'contributor').alert('11');
  assert.equal(alert.body.code, 'AGENT_ALERT_NOT_WATCHED');
  assert.deepEqual(alert.calls, []);
  assert.deepEqual(await harness(definition('sre', downAlerts), 'contributor').alert('999'), alert);
  assert.equal(await harness(definition('sre', downAlerts), 'admin').alert('11'), 'started');
  console.log('run-by-hand-targeting.spec: ok');
}

void run().catch((error) => {
  console.error(error);
  process.exit(1);
});
