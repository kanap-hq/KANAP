/**
 * The account an address names. Case and surrounding spaces do not count: an address is stored as it
 * was written, and people type it otherwise. Two accounts of a workspace may still differ by case
 * alone (written before a new one was refused): the exact address wins, and without one neither is
 * chosen.
 *
 * The typed address is lowered here, never in SQL: the count of refused sign-ins lowers it the same
 * way (`normalizeLoginIdentifier`), so no spelling reaches an account past its count.
 */

/** An address as two spellings of it are compared. */
export function addressKey(address: unknown): string {
  return typeof address === 'string' ? address.trim().toLowerCase() : '';
}

/** Among `accounts`, the one `address` names, or null (see above). */
export function accountOfAddress<T extends { email: string }>(accounts: readonly T[], address: unknown): T | null {
  const key = addressKey(address);
  if (!key) return null;
  const typed = String(address).trim();
  const exact = accounts.find((account) => account.email === typed);
  if (exact) return exact;
  const same = accounts.filter((account) => addressKey(account.email) === key);
  return same.length === 1 ? same[0] : null;
}

/** `accountOfAddress` for the many addresses of a file: the accounts are grouped by address once. */
export class AccountsByAddress<T extends { email: string }> {
  private readonly groups = new Map<string, T[]>();

  constructor(accounts: Iterable<T>) {
    for (const account of accounts) {
      const group = this.groups.get(addressKey(account.email));
      if (group) group.push(account);
      else this.groups.set(addressKey(account.email), [account]);
    }
  }

  find(address: unknown): T | null {
    return accountOfAddress(this.groups.get(addressKey(address)) ?? [], address);
  }

  /** Whether several accounts have this address and none is written exactly so: a refusal then says it. */
  isShared(address: unknown): boolean {
    return !this.find(address) && (this.groups.get(addressKey(address))?.length ?? 0) > 1;
  }
}
