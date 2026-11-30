import type { RecordHistoryRecord } from '../../record-history.inventory';
import type { HistoryFields } from '../field-rules';
import { hidden, shown } from '../field-rules';

/**
 * A person of Administration › Users: the History tab of the user dialog. Its own audit label is
 * `users`; two children name the person in `record_id` and are read by it (`childReads: 'record'`):
 * - `user_roles`: the person's roles, one write per save (`{ roles: [{ id, name }] }`); the main
 *   role is the person's own `role_id`, read from this label's entries;
 * - `user_data_access`: the person's data access (`{ mode, nodes: [{ type, name, code?, access }] }`).
 *
 * No other label enters: the sign-in events (`auth`) also carry the account in `record_id`, but a
 * sign-in, its address and its browser are not a change of the record.
 *
 * The page needs `users` at admin level, and the history is reserved to people with access to all
 * data (`unscopedOnly`): it holds the person's data access, which `GET /users/:id/data-access`
 * refuses to a limited person. The entry is read by `record-history.inventory.ts`; the fields by
 * `../fields.ts`.
 */
export const usersRecord = {
  table: 'users',
  module: 'users',
  level: 'admin',
  unscopedOnly: true,
  auditLabels: ['users'],
  family: 'user_account',
  children: {
    user_roles: 'set',
    user_data_access: 'set',
  },
  childReads: {
    user_roles: 'record',
    user_data_access: 'record',
  },
  explicitParentLabels: [],
  exclusions: [],
} as const satisfies RecordHistoryRecord;

/**
 * The person itself: what the user dialog shows (names, address, job title, phones, company,
 * department, status), the account type and the main role. The sign-in secrets, the Microsoft
 * identifier and the sign-in dates never come out; the other roles and the data access read from
 * their own children.
 */
const USER_FIELDS: HistoryFields = {
  first_name: shown(),
  last_name: shown(),
  email: shown(),
  job_title: shown(),
  business_phone: shown(),
  mobile_phone: shown(),
  company_id: shown('company'),
  department_id: shown('department'),
  status: shown(),
  // Local or Microsoft: the account type of the users grid.
  external_auth_provider: shown(),
  external_subject: hidden('the Microsoft identifier of the account, never shown'),
  external_synced_at: hidden('the date of the last directory refresh, not a change of the person'),
  password_hash: hidden('sign-in secret (the writers leave it out of the payload)'),
  password_changed: hidden('a change of password is not an entry of the history'),
  mfa_enabled: hidden('two-step verification, never shown'),
  mfa_secret: hidden('sign-in secret (the writers leave it out of the payload)'),
  last_login_at: hidden('a sign-in date, never shown'),
  locale: hidden('the person\'s language, absent from the user dialog'),
  // The main role: a right of its own, which some writers change alone (an import, `PATCH` with
  // `role_id`); shown as the main role by the role it names (`userChanges`, `presenters.ts`).
  role_id: shown('role'),
  role: hidden('the main role loaded with the person: role_id carries it'),
  company: hidden('the company loaded with the person: company_id carries it'),
  department: hidden('the department loaded with the person: department_id carries it'),
  data_access_mode: hidden('the user_data_access child carries the data access'),
  data_access_updated_at: hidden('timestamp of the data access, carried by its child'),
  data_access_updated_by: hidden('author of the data access, carried by its child', 'user'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
  updated_at: hidden('timestamp'),
};

/** The allow-list of the person's own label; the two children have their own presenter. */
export const usersFields: Readonly<Record<string, HistoryFields>> = {
  users: USER_FIELDS,
};
