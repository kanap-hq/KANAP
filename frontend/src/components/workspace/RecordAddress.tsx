import { useRef } from 'react';
import { Outlet, useLocation, useParams } from 'react-router-dom';
import { INTERFACE_LIST_ADDRESSES } from '../../lib/interfaceListAddresses';
import RecordNotFound from './RecordNotFound';

/**
 * The records' addresses: an id, a reference (`INT-4`) or `new`. A plain word is none of them, and
 * the API may answer it with something else than a record (`/applications/ids`): it leads to no
 * record. An interface also opens by its free code, which may be such a word (`sap-orders`): only
 * the lists of the API lead to none there.
 *
 * A new record's address opens its page anew, even from a record of the same family: a draft left
 * while it was being written is not offered again.
 */
export default function RecordAddress() {
  const { id } = useParams();
  const { pathname } = useLocation();
  const isNew = pathname.split('/').includes('new');
  const drafts = useRef({ isNew, opened: 0 });
  if (drafts.current.isNew !== isNew) {
    drafts.current = { isNew, opened: drafts.current.opened + (isNew ? 1 : 0) };
  }
  const namesNoRecord = (word: string) => (pathname.startsWith('/it/interfaces/')
    ? INTERFACE_LIST_ADDRESSES.includes(word.toLowerCase())
    : word !== 'new' && /^[a-z][a-z-]*$/.test(word));
  if (id && namesNoRecord(id)) {
    return <RecordNotFound listPath={pathname.slice(0, pathname.lastIndexOf(`/${id}`))} />;
  }
  return <Outlet key={drafts.current.opened} />;
}
