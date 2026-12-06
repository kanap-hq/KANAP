type Level = 'reader' | 'admin';

/**
 * The rights that read the company lookup (`GET /companies/lookup`), as the server lists them
 * (`ORGANISATION_LOOKUP_READERS`, `backend/src/common/lookup/lookup-requirements.ts`). A page that
 * holds a chosen company asks the lookup for its name only with one of them; without, it shows that
 * a company is chosen, unnamed, as the record's History does.
 */
const COMPANY_LOOKUP_READERS: ReadonlyArray<readonly [string, Level]> = [
  ['companies', 'reader'],
  ['departments', 'reader'],
  ['users', 'admin'],
  ['budget', 'reader'],
  ['contracts', 'reader'],
  ['reporting', 'reader'],
  ['tasks', 'reader'],
  ['portfolio_requests', 'reader'],
  ['portfolio_projects', 'reader'],
  ['applications', 'reader'],
  ['locations', 'reader'],
  ['infrastructure', 'reader'],
];

export function canReadCompanyLookup(hasLevel: (resource: string, level: Level) => boolean): boolean {
  return COMPANY_LOOKUP_READERS.some(([resource, level]) => hasLevel(resource, level));
}
