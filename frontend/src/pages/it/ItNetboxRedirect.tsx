import { Navigate, useSearchParams } from 'react-router-dom';
import { netboxReviewPath } from './netbox/netboxReviewPath';

/** The former `/it/netbox`: its objects are in the review, its mappings in the settings. */
export default function ItNetboxRedirect() {
  const [searchParams] = useSearchParams();
  const to = searchParams.get('view') === 'mappings' ? '/it/settings/netbox' : netboxReviewPath(searchParams.get('state'));
  return <Navigate to={to} replace />;
}
