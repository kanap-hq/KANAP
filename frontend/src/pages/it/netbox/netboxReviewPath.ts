/** The review of the Netbox objects. `state`, when a link names one, opens the list that holds these records. */
export function netboxReviewPath(state?: string | null): string {
  const list = state === 'linked' ? 'linked' : state === 'ignored' ? 'set_aside' : null;
  return `/it/inventory?source=netbox${list ? `&list=${list}` : ''}`;
}
