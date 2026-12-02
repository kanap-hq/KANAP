import * as assert from 'node:assert/strict';
import { MockTicketingProvider } from '../control-plane/providers/mocks/mock-ticketing.provider';

// Several categories or entities chosen reach the provider as roots: the listing stays bounded
// to them, as one root always did.
async function testSeveralRootsBoundTheListing() {
  const provider = new MockTicketingProvider();
  const context = {} as any;

  const twoCategories = await provider.listTicketsForScope(context, {
    scope: {
      mode: 'new_tickets_only',
      createdAfter: '2000-01-01T00:00:00.000Z',
      maxResults: 20,
      entityId: null,
      categoryId: null,
      categoryRootIds: ['finance', 'it'],
      categoryIds: ['finance', 'it'],
    },
  });
  assert.equal(twoCategories.ok, true);
  const categories = (twoCategories as any).data.tickets.map((ticket: any) => ticket.scope?.categoryId);
  assert.ok(categories.includes('finance'), 'a ticket of the first category is listed');
  assert.ok(categories.includes('it'), 'a ticket of the second category is listed');
  assert.deepEqual(categories.filter((category: string) => category !== 'finance' && category !== 'it'), []);

  const entityRoot = await provider.listTicketsForScope(context, {
    scope: {
      mode: 'new_tickets_only',
      createdAfter: '2000-01-01T00:00:00.000Z',
      maxResults: 20,
      entityId: null,
      categoryId: null,
      entityRootIds: ['finance'],
      entityIds: null,
    },
  });
  const entities = (entityRoot as any).data.tickets.map((ticket: any) => ticket.scope?.entityId);
  assert.deepEqual([...new Set(entities)], ['finance']);
}

async function run() {
  await testSeveralRootsBoundTheListing();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
