/**
 * The words `GET /interfaces/<word>` answers with a list instead of an interface, whatever their
 * case. Any other word may be the free code of an interface (`sap-orders`). The backend spec
 * `interface-list-addresses.spec.ts` compares this list with the routes of the server.
 */
export const INTERFACE_LIST_ADDRESSES: readonly string[] = ['ids', 'job-runners', 'jobs', 'map'];
