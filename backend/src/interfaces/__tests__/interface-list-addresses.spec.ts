import * as assert from 'node:assert/strict';
import { scanRoutes } from '../../audit/__tests__/controller-routes';
import { INTERFACE_LIST_ADDRESSES } from '../../../../frontend/src/lib/interfaceListAddresses';

// An interface is opened by an id, a reference or its free code (`sap-orders`): its page refuses
// only the words `GET /interfaces/<word>` answers with a list. A route added to the server is
// added to that list.

const words = scanRoutes().flatMap(({ route }) => /^GET \/interfaces\/([^/:]+)$/.exec(route)?.[1] ?? []);
assert.deepEqual([...INTERFACE_LIST_ADDRESSES].sort(), [...new Set(words)].sort());
console.log('interface list addresses: ok');
