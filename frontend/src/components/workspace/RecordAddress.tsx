import { Outlet, useLocation, useParams } from 'react-router-dom';
import RecordNotFound from './RecordNotFound';

/**
 * The records' addresses: an id, a reference (`INT-4`) or `new`. A plain word is none of them, and
 * the API may answer it with something else than a record (`/interfaces/ids`): it leads to no record.
 */
export default function RecordAddress() {
  const { id } = useParams();
  const { pathname } = useLocation();
  if (id && id !== 'new' && /^[a-z][a-z-]*$/.test(id)) {
    return <RecordNotFound listPath={pathname.slice(0, pathname.lastIndexOf(`/${id}`))} />;
  }
  return <Outlet />;
}
