import { AiEntityFilterRegistry, AiFilterFieldDef } from '../ai-filter.types';

const APPLICATION = 'A part of its name matches; an APP-n reference matches that application exactly.';
const count = (key: string, description: string): AiFilterFieldDef => ({ ai: key, grid: key, type: 'number', description, sortable: true, groupable: false });

/**
 * The half-interfaces (shared legs) of the middlewares, read through the services of their routes
 * (`query/ai-interface-shared-legs.query.ts`) with the interface target model on only: one row per
 * definition, those no interface uses included. Listed, filtered, grouped, sorted and paged in memory;
 * the `aggregate` block is descriptive and never reads its base table. Read with the right on
 * applications, as the routes. `inventory_of` lists a middleware's inventory instead
 * (`query/ai-middleware-leg-inventory.query.ts`).
 */
export const interfaceSharedLegsRegistry: AiEntityFilterRegistry = {
  entityType: 'interface_shared_legs',
  fields: {
    name: { ai: 'name', grid: 'name', type: 'text', description: 'Name of the half-interface. A part of it matches.', sortable: true, groupable: false },
    leg_type: {
      ai: 'leg_type',
      grid: 'leg_type',
      type: 'set',
      description: 'Its direction: extract carries the data of its business application to the middleware (the application is the source), '
        + 'load carries it from the middleware to its business application (the application is the target).',
      values: ['extract', 'load'],
      discoverable: true,
      sortable: true,
      groupable: true,
    },
    middleware: {
      ai: 'middleware', grid: 'middleware', type: 'text', description: `The middleware the half-interface runs through. ${APPLICATION}`, sortable: true, groupable: true,
    },
    business_application: {
      ai: 'business_application',
      grid: 'business_application',
      type: 'text',
      description: `The business application at its other end. ${APPLICATION}`,
      sortable: true,
      groupable: true,
    },
    interface_count: count('interface_count', 'Interfaces whose usages run through it (attached interfaces without usage aside).'),
    interface_instance_count: count('interface_instance_count', 'Interface instances whose usages run through it.'),
    usage_count: count('usage_count', 'Usages (links of an interface instance) that run through it.'),
    configuration_count: count('configuration_count', 'Its shared configurations (a pair of deployments each), those nobody uses included.'),
    created_at: { ai: 'created_at', grid: 'created_at', type: 'date', description: 'When the half-interface was created.', sortable: true, groupable: false },
    inventory_of: {
      ai: 'inventory_of',
      grid: 'inventory_of',
      type: 'text',
      description: 'A middleware by its APP-n or its exact name: lists its inventory, as the Legs tab of its page, its half-interfaces and the private '
        + 'legs of interfaces that run through it (`kind`), paged with its total, 30 rows a page at most. Only leg_type, business_application (one application, by APP-n '
        + 'or exact name) and q narrow it, in the order of the tab; aggregate_entities does not group it.',
      acceptedValueKind: 'application_reference_or_exact_name',
      examples: ['APP-4', 'SAP PI'],
      sortable: false,
      groupable: false,
    },
  },
  sortFields: {
    name: 'name',
    leg_type: 'leg_type',
    middleware: 'middleware',
    business_application: 'business_application',
    interface_count: 'interface_count',
    interface_instance_count: 'interface_instance_count',
    usage_count: 'usage_count',
    configuration_count: 'configuration_count',
    created_at: 'created_at',
  },
  defaultSort: { field: 'name', direction: 'asc' },
  aggregate: {
    baseTable: '',
    alias: 'isl',
    groupFields: {
      leg_type: { expression: 'leg_type' },
      middleware: { expression: 'middleware' },
      business_application: { expression: 'business_application' },
    },
  },
};
