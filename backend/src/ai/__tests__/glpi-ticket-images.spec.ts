import * as assert from 'node:assert/strict';
import { GlpiTicketingProvider } from '../control-plane/providers/glpi-ticketing.provider';
import { GlpiService } from '../glpi/glpi.service';

/**
 * The images a ticket cites are read only when their document belongs to that ticket: linked to
 * it, or to one of its follow-ups, tasks or solutions. The stand-in GLPI answers the calls of its
 * REST API (`Document/:id/Document_Item`, then the linked item).
 */

process.env.SSRF_ALLOWED_HOSTS = 'glpi.internal';

const LINKS: Record<string, unknown> = {
  1: [{ itemtype: 'Ticket', items_id: 59 }],
  2: [{ itemtype: 'ITILFollowup', items_id: 201 }],
  3: [{ itemtype: 'Ticket', items_id: 60 }],
  4: [{ itemtype: 'ITILFollowup', items_id: 202 }],
  5: [{ itemtype: 'TicketTask', items_id: 301 }],
  6: [{ itemtype: 'ITILSolution', items_id: 401 }],
  7: [{ itemtype: 'ITILFollowup', items_id: 203 }],
  8: [{ itemtype: 'ITILFollowup', items_id: 999 }, { itemtype: 'Computer', items_id: 59 }],
};
const ITEMS: Record<string, unknown> = {
  'ITILFollowup/201': { id: 201, itemtype: 'Ticket', items_id: 59, is_private: 0 },
  'ITILFollowup/202': { id: 202, itemtype: 'Ticket', items_id: 60, is_private: 0 },
  'ITILFollowup/203': { id: 203, itemtype: 'Ticket', items_id: 59, is_private: 1 },
  'TicketTask/301': { id: 301, tickets_id: 59, is_private: 0 },
  'ITILSolution/401': { id: 401, itemtype: 'Ticket', items_id: 59 },
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function run() {
  const downloads: string[] = [];
  const originalFetch = global.fetch;
  global.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const path = url.pathname.replace('/apirest.php/', '');
    if (path === 'initSession') return json({ session_token: 'session' });
    if (path === 'getFullSession' || path === 'killSession') return json({});
    const links = path.match(/^Document\/(\d+)\/Document_Item$/);
    if (links) return LINKS[links[1]] ? json(LINKS[links[1]]) : json(['ERROR_RIGHT_MISSING', 'You do not have permission.'], 403);
    if (ITEMS[path]) return json(ITEMS[path]);
    if (/^Document\/\d+$/.test(path) || !path.includes('/')) {
      downloads.push(path);
      return new Response(Buffer.from('image'), { status: 200, headers: { 'content-type': 'image/png' } });
    }
    return json(['ERROR_ITEM_NOT_FOUND', 'Item not found'], 404);
  }) as typeof fetch;

  try {
    const glpi = new GlpiService(
      { find: async () => ({ glpi_url: 'https://glpi.internal', glpi_user_token_encrypted: 'token', glpi_app_token_encrypted: null }) } as any,
      { decrypt: (value: string) => value } as any,
    );
    const provider = new GlpiTicketingProvider({} as any, glpi, {} as any);
    const read = async (target: string, sourceNoteId: string | null = null) => {
      downloads.length = 0;
      const result = await provider.readTicketAttachment({ tenantId: 'tenant-1', manager: {} } as any, {
        ticketId: '59', target, sourceNoteId, source: sourceNoteId ? 'ticket_note' : 'ticket_description',
      });
      return { ok: result.ok !== false, downloads: [...downloads], message: result.ok === false ? result.message : null };
    };
    const image = (id: number) => `/front/document.send.php?docid=${id}&itemtype=Ticket&items_id=59`;

    assert.deepEqual((await read(image(1))).downloads, ['Document/1'], 'an image of the ticket');
    assert.ok((await read(image(2), '201')).ok, 'an image linked to a follow-up only');
    assert.ok((await read(image(5))).ok, 'an image of a task');
    assert.ok((await read(image(6))).ok, 'an image of the solution');

    for (const [id, what] of [[3, 'another ticket'], [4, 'a follow-up of another ticket'], [8, 'an item that cannot be read'], [9, 'unreadable links']] as const) {
      const refused = await read(image(id));
      assert.equal(refused.ok, false, what);
      assert.deepEqual(refused.downloads, [], `${what}: nothing is downloaded`);
    }
    assert.match((await read(image(3))).message ?? '', /not attached to GLPI ticket 59/);
    assert.equal((await read('/pics/logo.png')).ok, false, 'an address without a document number');

    // A private follow-up shows its own image; the rest of the ticket does not reach it.
    assert.equal((await read(image(7))).ok, false);
    assert.ok((await read(image(7), '203')).ok);
    console.log('glpi-ticket-images.spec: ok');
  } finally {
    global.fetch = originalFetch;
  }
}

void run().catch((error) => {
  console.error(error);
  process.exit(1);
});
