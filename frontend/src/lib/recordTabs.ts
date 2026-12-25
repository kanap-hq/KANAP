/**
 * The record pages with several tabs: where each one lives and the tab it opens by default. An
 * address without a tab (`/it/applications/APP-4`) is an ordinary opening: the page takes the last
 * tab the person used on that type of record (`hooks/useRecordTab.ts`). A link that must look the
 * same to everyone (shared, sent, written by the assistant) names its tab: `withDefaultTab`.
 *
 * The server names the tab too in the links it gives out: `backend/src/ai/ai-page-urls.ts` (assistant,
 * MCP) and `backend/src/notifications/` (e-mails).
 */
export const RECORD_PAGES = {
  application: { path: '/it/applications', defaultTab: 'overview' },
  asset: { path: '/it/assets', defaultTab: 'overview' },
  technology: { path: '/it/technologies', defaultTab: 'overview' },
  incident: { path: '/it/incidents', defaultTab: 'overview' },
  location: { path: '/it/locations', defaultTab: 'overview' },
  connection: { path: '/it/connections', defaultTab: 'overview' },
  interface: { path: '/it/interfaces', defaultTab: 'overview' },
  budget: { path: '/ops/budget', defaultTab: 'overview' },
  contract: { path: '/ops/contracts', defaultTab: 'overview' },
  company: { path: '/master-data/companies', defaultTab: 'overview' },
  department: { path: '/master-data/departments', defaultTab: 'overview' },
  cost_center: { path: '/master-data/cost-centers', defaultTab: 'overview' },
  supplier: { path: '/master-data/suppliers', defaultTab: 'overview' },
  business_process: { path: '/master-data/business-processes', defaultTab: 'overview' },
  task: { path: '/portfolio/tasks', defaultTab: 'overview' },
  project: { path: '/portfolio/projects', defaultTab: 'summary' },
  request: { path: '/portfolio/requests', defaultTab: 'summary' },
  contributor: { path: '/portfolio/contributors', defaultTab: 'general' },
} as const;

export type RecordPageType = keyof typeof RECORD_PAGES;

/** A record's address: its page, its segment, what follows (a tab), then the query and the hash. */
const ADDRESS = /^(\/[^/?#]+\/[^/?#]+)\/([^/?#]+)(?:\/([^?#]*))?([?#].*)?$/;

function readAddress(path: string) {
  const match = ADDRESS.exec(path);
  if (!match || match[2] === 'new') return null;
  const page = Object.values(RECORD_PAGES).find((entry) => entry.path === match[1]);
  return page ? { page, record: `${match[1]}/${match[2]}`, tab: match[3] ?? '', rest: match[4] ?? '' } : null;
}

/** The address with the default tab of its page written in it; any other address as it is. */
export function withDefaultTab(path: string): string {
  const address = readAddress(path);
  return address && !address.tab ? `${address.record}/${address.page.defaultTab}${address.rest}` : path;
}

/**
 * The address of an ordinary opening, from one that names the default tab (the reports read those:
 * their Excel files hand the same addresses to others). A link to another tab keeps it.
 */
export function withoutDefaultTab(path: string): string {
  const address = readAddress(path);
  return address && address.tab === address.page.defaultTab ? `${address.record}${address.rest}` : path;
}
