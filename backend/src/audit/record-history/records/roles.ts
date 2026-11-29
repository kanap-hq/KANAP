import type { RecordHistoryRecord } from '../../record-history.inventory';
import type { HistoryFields } from '../field-rules';
import { hidden, shown } from '../field-rules';

/**
 * A role of Administration › Roles: the History button of its card. Its one audit label is `roles`
 * (`{ role_name, role_description, permissions? }`, and `duplicated_from` on a copy); the role has
 * no child: the people who hold it read the change in their own history (`user_roles`).
 *
 * The page needs `users` at admin level and is closed to a person in limited access, as the
 * assistant reserves the roles (`ai-policy.service.ts`, `UNSCOPED_ONLY_ENTITY_TYPES`).
 */
export const rolesRecord = {
  table: 'roles',
  module: 'users',
  level: 'admin',
  unscopedOnly: true,
  auditLabels: ['roles'],
  family: 'role',
  children: {},
  explicitParentLabels: [],
  exclusions: [],
} as const satisfies RecordHistoryRecord;

/**
 * The role itself: its name and description. Its rights and the role it was copied from have their
 * own lines (`roleChanges`, `presenters.ts`).
 */
const ROLE_FIELDS: HistoryFields = {
  role_name: shown(),
  role_description: shown(),
  permissions: hidden('read right by right by the role presenter'),
  duplicated_from: hidden('read by the role presenter, by the name it had then'),
  is_system: hidden('a shipped role is locked, never a change'),
  is_built_in: hidden('a shipped role is locked, never a change'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
  updated_at: hidden('timestamp'),
};

/** The allow-list of the role's audit label. */
export const rolesFields: Readonly<Record<string, HistoryFields>> = {
  roles: ROLE_FIELDS,
};
