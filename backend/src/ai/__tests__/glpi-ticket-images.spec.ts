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
  // A signature logo: one document, linked to a message of 60 other tickets, then to this one.
  10: [
    ...Array.from({ length: 60 }, (_, index) => ({ itemtype: 'ITILFollowup', items_id: 1000 + index })),
    { itemtype: 'ITILFollowup', items_id: 201 },
  ],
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
  const calls: string[] = [];
  const originalFetch = global.fetch;
  global.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const path = url.pathname.replace('/apirest.php/', '');
    if (path === 'initSession') return json({ session_token: 'session' });
    if (path === 'getFullSession' || path === 'killSession') return json({});
    const links = path.match(/^Document\/(\d+)\/Document_Item$/);
    if (links) {
      const rows = LINKS[links[1]] as unknown[] | undefined;
      if (!rows) return json(['ERROR_RIGHT_MISSING', 'Vous n\'avez pas les droits requis pour réaliser cette action.'], 403);
      const [from, to] = url.searchParams.get('range')!.split('-').map(Number);
      return json((url.searchParams.get('order') === 'DESC' ? [...rows].reverse() : rows).slice(from, to + 1));
    }
    calls.push(path);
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
    const provider = new GlpiTicketingProvider({} as any, glpi);
    const read = async (target: string, sourceNoteId: string | null = null) => {
      downloads.length = 0;
      calls.length = 0;
      const result = await provider.readTicketAttachment({ tenantId: 'tenant-1', manager: {} } as any, {
        ticketId: '59', target, sourceNoteId, source: sourceNoteId ? 'ticket_note' : 'ticket_description',
      });
      return { ok: result.ok !== false, downloads: [...downloads], message: result.ok === false ? result.message : null, errorCode: result.ok === false ? result.errorCode : null };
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

    // An image many messages share: the newest links are read, and the link to the message that
    // shows it is enough.
    assert.ok((await read(image(10))).ok, 'the newest link is the one of the ticket');
    assert.ok((await read(image(10), '201')).ok, 'an image shared by many messages');
    assert.deepEqual(calls.filter((path) => path.startsWith('ITILFollowup/')), [], 'no message is read again');

    // GLPI answers in the language of the account; a missing right is told apart from a failure.
    assert.equal((await read(image(9))).errorCode, 'forbidden', 'the account may not read documents');
    console.log('glpi-ticket-images.spec: ok');
  } finally {
    global.fetch = originalFetch;
  }
}

void run().catch((error) => {
  console.error(error);
  process.exit(1);
});
