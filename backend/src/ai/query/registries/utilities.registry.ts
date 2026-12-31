import { AiEntityFilterRegistry } from '../ai-filter.types';
import {
  SUPPORT_STATUSES,
  technologyOpenVulnerabilitiesSql,
  TECHNOLOGY_SERVER_COUNT,
  technologyServerFiguresJoin,
  technologySupportStatusSql,
} from '../ai-technologies.query';
import { kindAnd } from '../../../technologies/software-kind';

/**
 * Utilities: the common tools installed on the servers (7-Zip, Notepad++), listed and watched. Read
 * through `listAiTechnologies` with `kind: 'utility'`. Only what a utility shows is a field: no
 * family, hosting, lifecycle nor owner.
 */
export const utilitiesRegistry: AiEntityFilterRegistry = {
  entityType: 'utilities',
  fields: {
    reference: {
      ai: 'reference',
      grid: 'reference',
      type: 'set',
      description: 'Utility reference, such as UTI-12.',
      acceptedValueKind: 'UTI-n reference',
      examples: ['UTI-12'],
      sortable: true,
      groupable: false,
    },
    name: {
      ai: 'name',
      grid: 'name',
      type: 'text',
      description: 'Utility name (contains, without case), or the name of the catalog entry it was added from (catalog_entry).',
      sortable: true,
      groupable: false,
    },
    publisher: {
      ai: 'publisher',
      grid: 'editor',
      type: 'set',
      description: 'Publisher of the utility (exact name, without case).',
      aliases: ['editor', 'vendor'],
      dynamic: true,
      discoverable: true,
      sortable: true,
      groupable: true,
    },
    version: {
      ai: 'version',
      grid: 'version',
      type: 'set',
      description: 'Version label of the utility, exact and without case; [null] keeps a utility with no version. Values come from get_filter_values. Each item\'s versions_in_use names the versions in use, and get_entity_detail lists every version with its servers.',
      acceptedValueKind: 'exact version label',
      examples: ['24.09'],
      dynamic: true,
      discoverable: true,
      sortable: false,
      groupable: false,
    },
    server_count: {
      ai: 'server_count',
      grid: 'server_count',
      type: 'number',
      description: 'Number of servers the utility is installed on directly; retired assets are not counted.',
      sortable: true,
      groupable: false,
      aggregable: true,
    },
    support_status: {
      ai: 'support_status',
      grid: 'support_status',
      type: 'set',
      description: 'Most severe support state among the versions in use, by the rule of the technologies. The End of support report leaves the utilities out: their dates are read here and on their record.',
      values: [...SUPPORT_STATUSES],
      sortable: true,
      groupable: true,
    },
    open_vulnerabilities: {
      ai: 'open_vulnerabilities',
      grid: 'open_vulnerabilities',
      type: 'number',
      description: 'Number of CVE still to review that alert. A utility whose vulnerability_alerts is false counts none here: each item\'s excluded_vulnerabilities gives those still to review and out of the alerts, so 0 alone does not mean none. null when the vulnerability feed is off, and vulnerability_search says what was searched, as on a technology.',
      sortable: true,
      groupable: false,
      aggregable: true,
    },
    vulnerability_alerts: {
      ai: 'vulnerability_alerts',
      grid: 'vulnerability_alerts',
      type: 'set',
      description: 'Whether the vulnerabilities of the utility count in the alerts. A workspace setting gives the value of the new ones.',
      values: ['true', 'false'],
      discoverable: true,
      sortable: false,
      groupable: true,
    },
    has_identifier: {
      ai: 'has_identifier',
      grid: 'has_identifier',
      type: 'set',
      description: 'Whether vulnerabilities can be looked up for the utility: false when it has neither a CPE product nor a CVE.org name.',
      values: ['true', 'false'],
      sortable: false,
      groupable: false,
    },
  },
  sortFields: {
    label: 'name',
    reference: 'reference',
    name: 'name',
    publisher: 'editor',
    server_count: 'server_count',
    support_status: 'support_status',
    open_vulnerabilities: 'open_vulnerabilities',
    created_at: 'created_at',
    updated_at: 'updated_at',
  },
  defaultSort: {
    field: 'name',
    direction: 'asc',
  },
  aggregate: {
    baseTable: 'technologies',
    alias: 't',
    baseWhere: `t.kind = 'utility'`,
    groupFields: {
      // One group per publisher whatever the case, as the technologies.
      publisher: {
        expression: `(SELECT min(pt.editor COLLATE "C") FROM technologies pt
                       WHERE pt.tenant_id = t.tenant_id AND lower(pt.editor) = lower(t.editor)${kindAnd('pt', ['utility'])})`,
      },
      support_status: { expression: technologySupportStatusSql('t') },
      vulnerability_alerts: { expression: 't.vulnerability_alerts::text' },
    },
    metricFields: {
      server_count: { expression: TECHNOLOGY_SERVER_COUNT, joins: [technologyServerFiguresJoin('t')], type: 'number' },
      open_vulnerabilities: { expression: technologyOpenVulnerabilitiesSql('t'), type: 'number' },
    },
  },
};
