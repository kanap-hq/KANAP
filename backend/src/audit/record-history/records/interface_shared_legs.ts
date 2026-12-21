import type { RecordHistoryRecord } from '../../record-history.inventory';
import type { HistoryFields } from '../field-rules';
import { hidden, shown } from '../field-rules';

/**
 * The shared leg (the definition several interfaces reuse): its own rows, its shared
 * configurations and their network links.
 *
 * A configuration and its links keep their own id in `record_id`; their writer hands the shared
 * leg as an explicit parent (`parent: { table: 'interface_shared_legs', id }`). A configuration is
 * the shared form of a binding (two deployments and the same technical values), named by its two deployments.
 * The allow-list of `interface_connection_links` lives with the interface, the other record that
 * reads them (`records/interfaces.ts`).
 *
 * Its family is closed to a Business Contributor whose applications access is limited, as the
 * interface it belongs to.
 */
export const interfaceSharedLegsRecord = {
  table: 'interface_shared_legs',
  module: 'applications',
  level: 'reader',
  auditLabels: ['interface_shared_legs'],
  family: 'interface_shared_leg',
  children: {
    interface_shared_configs: 'shared_config',
    interface_connection_links: 'link',
  },
  childRights: { interface_connection_links: { resource: 'infrastructure', level: 'reader' } },
  explicitParentLabels: ['interface_shared_configs', 'interface_connection_links'],
  exclusions: [],
} as const satisfies RecordHistoryRecord;

/** A shared leg, as the Flow tab names a leg: its name, type, applications and exchange settings. */
const INTERFACE_SHARED_LEG_FIELDS: HistoryFields = {
  name: shown(),
  leg_type: shown(),
  business_application_id: shown('application'),
  middleware_application_id: shown('application'),
  trigger_type: shown(),
  integration_pattern: shown(),
  data_format: shown(),
  job_name: shown(),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
  updated_at: hidden('timestamp'),
};

/** A shared configuration: the technical values of a binding, between two deployments. */
const INTERFACE_SHARED_CONFIG_FIELDS: HistoryFields = {
  status: shown(),
  source_endpoint: shown(),
  target_endpoint: shown(),
  trigger_details: shown(),
  env_job_name: shown(),
  leg_type: hidden('role checked against the local leg'),
  produced_format: hidden('technical output snapshot'),
  result_name: hidden('internal treatment result'),
  job_runner_instance_id: hidden('internal executor deployment'),
  job_runner_label: hidden('internal executor label'),
  authentication_mode: shown(),
  monitoring_url: shown(),
  env_notes: shown(),
  integration_tool_application_id: shown('application'),
  shared_leg_id: hidden('parent link, the shared leg whose history reads it'),
  source_instance_id: hidden('deployment link, named by the interface screens'),
  target_instance_id: hidden('deployment link, named by the interface screens'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
  updated_at: hidden('timestamp'),
};

/** The allow-lists of the shared leg's audit labels. */
export const interfaceSharedLegsFields: Readonly<Record<string, HistoryFields>> = {
  interface_shared_legs: INTERFACE_SHARED_LEG_FIELDS,
  interface_shared_configs: INTERFACE_SHARED_CONFIG_FIELDS,
};
