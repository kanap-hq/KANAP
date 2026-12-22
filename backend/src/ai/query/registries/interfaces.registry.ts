import { businessEndSql, routeTypesSql } from '../../../interfaces/interface-business';
import { AiEntityFilterRegistry, AiFilterFieldDef } from '../ai-filter.types';
import { ENVIRONMENTS } from '../../../interfaces/services/interfaces-base.service';
import { flowGroup } from '../../../interfaces/interface-flow-values';
import { middlewareJoins } from '../../../interfaces/interface-middleware';
import { effectiveCompanyIdsSql, hasOutOfRuleSql } from '../../../interfaces/interface-companies';

const baseRegistry: AiEntityFilterRegistry = {
  entityType: 'interfaces',
  fields: {
    lifecycle: {
      ai: 'lifecycle',
      grid: 'lifecycle',
      type: 'set',
      description: 'Interface lifecycle.',
      dynamic: true,
      discoverable: true,
      sortable: true,
      groupable: true,
    },
    criticality: {
      ai: 'criticality',
      grid: 'criticality',
      type: 'set',
      description: 'Interface criticality.',
      dynamic: true,
      discoverable: true,
      sortable: true,
      groupable: true,
    },
    interface_type: {
      ai: 'interface_type',
      grid: 'interface_type',
      type: 'set',
      description: 'Interface type.',
      dynamic: true,
      discoverable: true,
      sortable: false,
      groupable: true,
    },
    data_category: {
      ai: 'data_category',
      grid: 'data_category',
      type: 'set',
      description: 'Interface data category.',
      dynamic: true,
      discoverable: true,
      sortable: false,
      groupable: true,
    },
    data_class: {
      ai: 'data_class',
      grid: 'data_class',
      type: 'set',
      description: 'Interface data class.',
      dynamic: true,
      discoverable: true,
      sortable: false,
      groupable: true,
    },
    integration_route_type: {
      ai: 'integration_route_type',
      grid: 'integration_route_type',
      type: 'set',
      description: 'Interface route type.',
      values: ['direct', 'via_middleware'],
      discoverable: true,
      sortable: true,
      groupable: true,
    },
    integration_pattern: {
      ai: 'integration_pattern',
      grid: 'integration_pattern',
      type: 'set',
      description: 'Integration patterns on any leg. Pattern and format can match different legs. [null] finds interfaces without a pattern.',
      dynamic: true,
      discoverable: true,
      sortable: false,
      groupable: true,
      aliases: ['pattern'],
    },
    data_format: {
      ai: 'data_format',
      grid: 'data_format',
      type: 'set',
      description: 'Data formats on any leg. [null] finds interfaces without a format.',
      dynamic: true,
      discoverable: true,
      sortable: false,
      groupable: true,
      aliases: ['format'],
    },
    middleware: {
      ai: 'middleware',
      grid: 'middleware',
      type: 'set',
      description: 'Middleware applications on the interface. Use APP references from get_filter_values, which also gives the names. '
        + 'Any selected application matches. [null] finds interfaces without middleware.',
      dynamic: true,
      discoverable: true,
      sortable: false,
      groupable: true,
      aliases: ['eai', 'middleware_applications'],
    },
    source_application: {
      ai: 'source_application',
      grid: 'source_application_name',
      type: 'text',
      description: 'Source application name.',
      sortable: false,
      groupable: true,
    },
    target_application: {
      ai: 'target_application',
      grid: 'target_application_name',
      type: 'text',
      description: 'Target application name.',
      sortable: false,
      groupable: true,
    },
    business_process: {
      ai: 'business_process',
      grid: 'business_process_name',
      type: 'text',
      description: 'Linked business process name.',
      sortable: false,
      groupable: true,
    },
    companies: {
      ai: 'companies',
      grid: 'companies',
      type: 'set',
      description: 'The companies of the interface, by name. Unless restricted, they are computed: the companies common to its source and target applications, '
        + 'else the companies of both (none when neither application has a company). Its restriction (restricted_companies), when it names any, gives them instead. '
        + 'Read with the right on companies (Master data). [null] matches the interfaces without a company. Values come from get_filter_values.',
      dynamic: true,
      discoverable: true,
      sortable: false,
      groupable: true,
      aliases: ['company', 'societes', 'societe'],
    },
    restricted_companies: {
      ai: 'restricted_companies',
      grid: 'restricted_companies',
      type: 'set',
      description: 'The restriction of the interface: the companies entered by hand, each a company of its source or target application. '
        + '[null] matches the interfaces without a restriction, whose companies are computed. Read with the right on companies (Master data).',
      dynamic: true,
      discoverable: true,
      sortable: false,
      groupable: true,
      aliases: ['restriction', 'company_restriction'],
    },
    companies_out_of_rule: {
      ai: 'companies_out_of_rule',
      grid: 'companies_out_of_rule',
      type: 'set',
      description: 'Whether the restriction names a company of none of the source and target applications (entered before the rule; removing it stays allowed).',
      values: ['true', 'false'],
      discoverable: true,
      sortable: false,
      groupable: true,
    },
  },
  sortFields: {
    label: 'name',
    interface_reference: 'interface_reference',
    integration_route_type: 'integration_route_type',
    interface_id: 'interface_id',
    name: 'name',
    lifecycle: 'lifecycle',
    criticality: 'criticality',
    created_at: 'created_at',
    updated_at: 'updated_at',
  },
  defaultSort: {
    field: 'created_at',
    direction: 'desc',
  },
  aggregate: {
    baseTable: 'interfaces',
    alias: 'i',
    groupFields: {
      lifecycle: { expression: 'i.lifecycle' },
      criticality: { expression: 'i.criticality' },
      interface_type: { expression: 'i.interface_type' },
      data_category: { expression: 'i.data_category' },
      data_class: { expression: 'i.data_class' },
      integration_route_type: { expression: 'routes.code', joins: [`LEFT JOIN LATERAL unnest(${routeTypesSql}) routes(code) ON true`] },
      integration_pattern: flowGroup('integration_pattern'),
      data_format: flowGroup('data_format'),
      middleware: { expression: 'ma.sequential_id', joins: middlewareJoins('i') },
      source_application: {
        expression: 'sa.name',
        joins: [`LEFT JOIN applications sa ON sa.tenant_id = i.tenant_id AND sa.id = ANY((${businessEndSql('source')})::uuid[])`],
      },
      target_application: {
        expression: 'ta.name',
        joins: [`LEFT JOIN applications ta ON ta.tenant_id = i.tenant_id AND ta.id = ANY((${businessEndSql('target')})::uuid[])`],
      },
      business_process: {
        expression: 'bp.name',
        joins: ['LEFT JOIN business_processes bp ON bp.id = i.business_process_id AND bp.tenant_id = i.tenant_id'],
      },
      // An interface of several companies counts in each.
      companies: {
        expression: 'co_g.name',
        joins: [
          `LEFT JOIN LATERAL unnest(${effectiveCompanyIdsSql('i')}) AS ec_g(company_id) ON true`,
          'LEFT JOIN companies co_g ON co_g.id = ec_g.company_id AND co_g.tenant_id = i.tenant_id',
        ],
      },
      restricted_companies: {
        expression: 'rc_g.name',
        joins: [
          'LEFT JOIN interface_companies ic_g ON ic_g.interface_id = i.id AND ic_g.tenant_id = i.tenant_id',
          'LEFT JOIN companies rc_g ON rc_g.id = ic_g.company_id AND rc_g.tenant_id = i.tenant_id',
        ],
      },
      companies_out_of_rule: { expression: `CASE WHEN ${hasOutOfRuleSql('i')} THEN 'true' ELSE 'false' END` },
    },
  },
};

const ENVIRONMENT_VALUES: string[] = [...ENVIRONMENTS];
const SAME_INSTANCE = 'Every instance condition holds on the same instance of the interface. One value.';

/**
 * The instance selection (`interface-instance-selection.ts`), under the server's names: the
 * executors pass these filters to the list as its `interfaceInstanceSelection`, never as columns. Grouped by
 * `environment` or `used_environment`, a group counts its interfaces (`count`) and its instances
 * (`interface_instance_count`).
 */
const INTERFACE_INSTANCE_FIELDS: Record<string, AiFilterFieldDef> = {
  environment: {
    ai: 'environment',
    grid: 'environment',
    type: 'set',
    description: 'Attachment of an interface instance: the environment the flow is for, chosen when the instance is created. '
      + 'A QA instance whose links use Prod deployments is attached to qa, not prod; used_environment reads the deployments. '
      + `Keeps the interfaces with an instance attached there. ${SAME_INSTANCE}`,
    values: ENVIRONMENT_VALUES,
    discoverable: true,
    sortable: false,
    groupable: true,
  },
  used_environment: {
    ai: 'used_environment',
    grid: 'used_environment',
    type: 'set',
    description: 'An environment an interface instance really uses: one deployment of its links (source, target or middleware relay) is in it, '
      + 'whatever the attachment (environment). A QA instance using a Prod middleware matches prod here. '
      + `Grouped, an instance using several environments counts in each. ${SAME_INSTANCE}`,
    values: ENVIRONMENT_VALUES,
    discoverable: true,
    sortable: false,
    groupable: true,
  },
  exclude_environment: {
    ai: 'exclude_environment',
    grid: 'exclude_environment',
    type: 'set',
    description: 'Leaves out the instances attached to this environment: with used_environment prod and exclude_environment prod, '
      + `the non-production instances that use production. ${SAME_INSTANCE}`,
    values: ENVIRONMENT_VALUES,
    discoverable: true,
    sortable: false,
    groupable: false,
  },
  outside_interface_instance_environment: {
    ai: 'outside_interface_instance_environment',
    grid: 'outside_interface_instance_environment',
    type: 'set',
    description: `true keeps the instances that use a deployment of another environment than their attachment. ${SAME_INSTANCE}`,
    values: ['true'],
    discoverable: true,
    sortable: false,
    groupable: false,
  },
  cross_environment: {
    ai: 'cross_environment',
    grid: 'cross_environment',
    type: 'set',
    description: `true keeps the instances with a link from a deployment of one environment to a deployment of another. ${SAME_INSTANCE}`,
    values: ['true'],
    discoverable: true,
    sortable: false,
    groupable: false,
  },
  cross_source_environment: {
    ai: 'cross_source_environment',
    grid: 'cross_source_environment',
    type: 'set',
    description: `Keeps the instances with a link that leaves a deployment of this environment for another environment. ${SAME_INSTANCE}`,
    values: ENVIRONMENT_VALUES,
    discoverable: true,
    sortable: false,
    groupable: false,
  },
  cross_target_environment: {
    ai: 'cross_target_environment',
    grid: 'cross_target_environment',
    type: 'set',
    description: `Keeps the instances with a link that reaches a deployment of this environment from another environment. ${SAME_INSTANCE}`,
    values: ENVIRONMENT_VALUES,
    discoverable: true,
    sortable: false,
    groupable: false,
  },
  interface_instance_companies: {
    ai: 'interface_instance_companies',
    grid: 'interface_instance_companies',
    type: 'set',
    description: 'A company an interface instance runs for, by name or COMP reference (values from get_filter_values). The instance asks for '
      + 'the companies of its restriction, or without one those of its interface (companies); each end of its links keeps those its '
      + 'deployment serves, and the instance runs for the companies common to its source and target ends, else for those of both '
      + '(with an end still missing, for the companies it asks for). An instance without a link runs for none. '
      + `Read with the right on companies (Master data). ${SAME_INSTANCE}`,
    dynamic: true,
    discoverable: true,
    sortable: false,
    groupable: false,
  },
};

/**
 * The half-interface filter of the list (`sharedLegFilter`), by name: the executors pass it to the list as its
 * `sharedLeg`, never as a column. Its values are the names its group reads, null for an interface without one.
 */
export const HALF_INTERFACE_FIELD = 'half_interface';
const HALF_INTERFACE: AiFilterFieldDef = {
  ai: HALF_INTERFACE_FIELD,
  grid: HALF_INTERFACE_FIELD,
  type: 'set',
  description: 'A half-interface (a leg shared through a middleware) one of the interface\'s legs uses, by its whole name, case ignored (values from get_filter_values). '
    + 'A name several half-interfaces carry keeps the interfaces of each, and the answer says so. [null] keeps the interfaces none of whose legs '
    + 'uses one. One value.',
  dynamic: true,
  discoverable: true,
  sortable: false,
  groupable: false,
  aliases: ['half_interfaces', 'shared_leg'],
};

/** The filters that select interface instances (`interfaceInstanceSelection`), by the server's names. */
export const INTERFACE_INSTANCE_SELECTION_FIELDS = Object.keys(INTERFACE_INSTANCE_FIELDS);

/** The groups that read the kept instances rather than the interface row. */
export const INTERFACE_INSTANCE_GROUPS = new Set(['environment', 'used_environment']);

/**
 * The instance selection and the sorts on the
 * counters of the kept instances (`interfaces-list.service.ts`). One object, as the static registries.
 */
export const interfacesRegistry: AiEntityFilterRegistry = {
  ...baseRegistry,
  fields: {
    ...baseRegistry.fields,
    companies: {
      ...baseRegistry.fields.companies,
      description: `${baseRegistry.fields.companies.description} These are the companies of the interface; `
        + 'for the companies one of its instances runs for, use interface_instance_companies.',
    },
    ...INTERFACE_INSTANCE_FIELDS,
    [HALF_INTERFACE_FIELD]: HALF_INTERFACE,
  },
  // The values of the instance companies are the companies of the interfaces (get_filter_values), those of the
  // half-interface the names of the definitions the legs use; no group (two half-interfaces may share a name).
  aggregate: {
    ...baseRegistry.aggregate,
    groupFields: {
      ...baseRegistry.aggregate.groupFields,
      interface_instance_companies: baseRegistry.aggregate.groupFields.companies,
      [HALF_INTERFACE_FIELD]: {
        expression: 'sl_g.name',
        joins: ['LEFT JOIN interface_legs l_g ON l_g.tenant_id = i.tenant_id AND l_g.interface_id = i.id AND l_g.shared_leg_id IS NOT NULL',
          'LEFT JOIN interface_shared_legs sl_g ON sl_g.tenant_id = l_g.tenant_id AND sl_g.id = l_g.shared_leg_id'],
      },
    },
  },
  sortFields: {
    ...baseRegistry.sortFields,
    interface_instance_count: 'interface_instance_count',
    environment_count: 'environment_count',
    usage_count: 'usage_count',
    shared_leg_count: 'shared_leg_count',
  },
};
