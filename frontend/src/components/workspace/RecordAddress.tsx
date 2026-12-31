import { Outlet, useLocation, useParams } from 'react-router-dom';
import { INTERFACE_LIST_ADDRESSES } from '../../lib/interfaceListAddresses';
import RecordNotFound from './RecordNotFound';

/**
 * The records' addresses: an id, a reference (`INT-4`) or `new`. A plain word is none of them, and
 * the API may answer it with something else than a record (`/applications/ids`): it leads to no
 * record. An interface also opens by its free code, which may be such a word (`sap-orders`): only
 * the lists of the API lead to none there.
 */
export default function RecordAddress() {
  const { id } = useParams();
  const { pathname } = useLocation();
  const namesNoRecord = (word: string) => (pathname.startsWith('/it/interfaces/')
    ? INTERFACE_LIST_ADDRESSES.includes(word.toLowerCase())
    : word !== 'new' && /^[a-z][a-z-]*$/.test(word));
  if (id && namesNoRecord(id)) {
    return <RecordNotFound listPath={pathname.slice(0, pathname.lastIndexOf(`/${id}`))} />;
  }
  return <Outlet />;
}
