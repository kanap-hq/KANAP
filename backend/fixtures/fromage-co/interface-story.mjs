// The interfaces of Fromage & Co with its partners, written by the runner (setup-tenant.mjs) through
// the API after those of 21-interfaces.csv: the bank, the approved invoicing platform, the carrier,
// the distributors and the payroll provider. One has two sources, one two destinations. And the
// messages of the interfaces, with their mapping rules. Application names, field names and job names
// are not translated; the other texts go through the runner's `t`, so the translation generator reads
// them here (translations/fields.mjs, RUNNER_FILES).

const SAP = 'SAP S/4HANA';
const EXPENSES = 'SAP Concur';
const TALEND = 'Talend Data Integration';
const BANK = 'Montclar Connect';
const INVOICING = 'Factuvallon';
const CARRIER = 'Frigolane Tracking';
const TRACEABILITY = 'CheeseTrack';
const PORTAL = 'Fromage B2B Portal';
const HR = 'Workday HCM';
const PAYROLL = 'Salariane Payroll';

/** How a flow runs: trigger, pattern, format. */
const how = (trigger_type, integration_pattern, data_format) => ({ trigger_type, integration_pattern, data_format });

/**
 * The interfaces added to those of 21-interfaces.csv. `flows`: each input and output of the
 * middleware, or the direct flow, `[leg type, application, how it runs]`. `instances`: the
 * environments, with the flows set up in each: `from` and `to` name the application whose deployment
 * is used, `job` the job (`on`: the application that runs it), `over` the network connections it uses
 * (refs of 23-connections.csv).
 */
export function partnerInterfaces(t) {
  return [
    {
      code: 'IF-FROMAGE-015', name: t('Outgoing payments'), interface_type: 'bank', data_category: 'transactional',
      business_purpose: t('Send supplier payments and expense refunds to the bank in one file'),
      sources: [SAP, EXPENSES], targets: [BANK], middleware: TALEND, process: 'Procure-to-Pay',
      criticality: 'high', data_class: 'restricted', contains_pii: true,
      pii_description: t('Names and bank details of employees and of suppliers who are private persons'),
      impact_of_failure: t('Suppliers and employees are paid late. Finance can enter urgent payments on the website of the bank.'),
      flows: [
        ['extract', SAP, how('scheduled', 'file_transfer_batch', 'xml')],
        ['extract', EXPENSES, how('scheduled', 'rest_api_sync', 'json')],
        ['load', BANK, how('scheduled', 'file_transfer_batch', 'xml')],
      ],
      instances: [{
        environment: 'prod',
        flows: [
          { leg: 'extract', from: SAP, to: TALEND, over: ['CONN-FROMAGE-007'],
            job: { name: 'PAY_EXTRACT_SAP', on: TALEND, source_addresses: '/out/payments/sap', target_addresses: '/in/payments', authentication_mode: 'service_account', trigger_details: t('Every working day at 16:00') } },
          { leg: 'extract', from: EXPENSES, to: TALEND, over: ['CONN-FROMAGE-006'],
            job: { name: 'PAY_EXTRACT_CONCUR', on: TALEND, source_addresses: '/expense/payment-batches', target_addresses: '/in/payments', authentication_mode: 'oauth2', trigger_details: t('Every Tuesday and Friday at 15:30') } },
          { leg: 'load', from: TALEND, to: BANK, over: ['CONN-FROMAGE-006'],
            job: { name: 'PAY_SEND_BANK', on: TALEND, source_addresses: '/out/sepa', target_addresses: 'sftp://files.banque-montclar.example/payments', authentication_mode: 'certificate', trigger_details: t('Every working day at 17:00, after both approvals') } },
        ],
      }],
    },
    {
      code: 'IF-FROMAGE-016', name: t('Customer invoices'), interface_type: 'regulatory', data_category: 'transactional',
      business_purpose: t('Issue customer invoices through the approved platform, as the electronic invoicing rules require'),
      sources: [SAP], targets: [INVOICING], process: 'Order-to-Cash',
      criticality: 'high', data_class: 'confidential', contains_pii: false,
      impact_of_failure: t('Invoices wait in SAP and customers pay later. Invoices must leave within the month.'),
      flows: [['direct', INVOICING, how('scheduled', 'rest_api_async', 'xml')]],
      instances: [
        { environment: 'prod', flows: [{ leg: 'direct', from: SAP, to: INVOICING, over: ['CONN-FROMAGE-006'],
          job: { name: 'INVOICE_SEND', on: SAP, source_addresses: '/sap/invoices/outbound', target_addresses: 'https://api.factuvallon.example/v1/invoices', authentication_mode: 'oauth2', trigger_details: t('Every hour from 07:00 to 19:00') } }] },
        { environment: 'qa', flows: [{ leg: 'direct', from: SAP, to: INVOICING, over: ['CONN-FROMAGE-006'],
          job: { name: 'INVOICE_SEND', on: SAP, source_addresses: '/sap/invoices/outbound', target_addresses: 'https://test.factuvallon.example/v1/invoices', authentication_mode: 'oauth2', trigger_details: t('On request, for the pilot customers') } }] },
      ],
    },
    {
      code: 'IF-FROMAGE-017', name: t('Shipping notices'), interface_type: 'supplier', data_category: 'transactional',
      business_purpose: t('Announce each departure to the refrigerated carrier and to the cold chain traceability'),
      sources: [SAP], targets: [CARRIER, TRACEABILITY], middleware: TALEND, process: 'Supply Chain Management',
      criticality: 'high', data_class: 'internal', contains_pii: false,
      impact_of_failure: t('The carrier prepares trucks from phone calls and the traceability of deliveries is completed by hand.'),
      flows: [
        ['extract', SAP, how('event_based', 'rest_api_sync', 'json')],
        ['load', CARRIER, how('event_based', 'file_transfer_batch', 'edi_edifact')],
        ['load', TRACEABILITY, how('event_based', 'db_link_view', 'json')],
      ],
      instances: [{
        environment: 'prod',
        flows: [
          { leg: 'extract', from: SAP, to: TALEND, over: ['CONN-FROMAGE-007'],
            job: { name: 'SHIP_EXTRACT', on: TALEND, source_addresses: '/sap/deliveries', target_addresses: '/jobs/ship_extract', authentication_mode: 'service_account', trigger_details: t('When a delivery leaves the warehouse') } },
          { leg: 'load', from: TALEND, to: CARRIER, over: ['CONN-FROMAGE-006'],
            job: { name: 'SHIP_SEND_CARRIER', on: TALEND, source_addresses: '/jobs/ship_extract', target_addresses: 'sftp://edi.frigolane.example/desadv', authentication_mode: 'certificate' } },
          { leg: 'load', from: TALEND, to: TRACEABILITY, over: ['CONN-FROMAGE-009'],
            job: { name: 'SHIP_SEND_CHEESETRACK', on: TALEND, source_addresses: '/jobs/ship_extract', target_addresses: 'cheesetrack.deliveries', authentication_mode: 'service_account' } },
        ],
      }],
    },
    {
      code: 'IF-FROMAGE-018', name: t('Distributor orders'), interface_type: 'customer', data_category: 'transactional',
      business_purpose: t('Create in SAP the orders that distributors place on the B2B portal'),
      sources: [PORTAL], targets: [SAP], process: 'Order-to-Cash',
      criticality: 'high', data_class: 'confidential', contains_pii: true,
      pii_description: t('Name and phone number of the person who placed the order'),
      impact_of_failure: t('Orders stay on the portal. Customer service enters the urgent ones in SAP.'),
      flows: [['direct', SAP, how('real_time', 'rest_api_sync', 'json')]],
      instances: [{ environment: 'prod', flows: [{ leg: 'direct', from: PORTAL, to: SAP, over: ['CONN-FROMAGE-012'],
        job: { name: 'ORDER_CREATE', on: PORTAL, source_addresses: '/api/orders', target_addresses: '/sap/sales-orders', authentication_mode: 'service_account', trigger_details: t('As soon as an order is confirmed') } }] }],
    },
    {
      code: 'IF-FROMAGE-019', name: t('Pay elements'), interface_type: 'provider', data_category: 'transactional',
      business_purpose: t('Send the monthly pay elements of the French company to the payroll provider'),
      sources: [HR], targets: [PAYROLL], process: 'Employee Lifecycle Management',
      criticality: 'high', data_class: 'restricted', contains_pii: true,
      pii_description: t('Identity, salary, absences and bank details of employees'),
      impact_of_failure: t('Payslips are late. The previous month can be paid again as an advance.'),
      flows: [['direct', PAYROLL, how('scheduled', 'file_transfer_batch', 'csv')]],
      instances: [{ environment: 'prod', flows: [{ leg: 'direct', from: HR, to: PAYROLL,
        job: { name: 'PAYROLL_EXPORT', on: HR, source_addresses: '/reports/payroll-inputs', target_addresses: 'sftp://files.salariane.example/inputs', authentication_mode: 'certificate', trigger_details: t('The 20th of each month at 18:00') } }] }],
    },
  ];
}

/**
 * The messages: interface, name, the application that receives it, and the rules `[group, title,
 * operation, source fields, target fields, remark]`. A field of the second source of an interface
 * names its application: `[field, application]`.
 */
export function interfaceMessages(t) {
  return [
    ['IF-FROMAGE-001', t('Customer'), 'Salesforce Sales Cloud', [
      ['Head', t('Customer number'), 'direct', ['KNA1.KUNNR'], ['Account.AccountNumber'], null],
      ['Head', t('Customer name'), 'merge', ['KNA1.NAME1', 'KNA1.NAME2'], ['Account.Name'], t('Both names, separated by a space')],
      ['Head', t('Country'), 'lookup', ['KNA1.LAND1'], ['Account.BillingCountryCode'], t('ISO country code')],
      ['Head', t('Account owner'), 'default', [], ['Account.OwnerId'], t('The regional sales manager until a sales person is named')],
      ['Item', t('Price list'), 'lookup', ['KNVV.PLTYP'], ['PricebookEntry.Pricebook2Id'], t('One price book per SAP price list')],
      ['Item', t('Net price'), 'direct', ['KONP.KBETR'], ['PricebookEntry.UnitPrice'], null],
    ]],
    ['IF-FROMAGE-004', t('Production batch'), SAP, [
      ['Head', t('Batch number'), 'direct', ['batch.number'], ['MCH1.CHARG'], null],
      ['Head', t('Production site'), 'lookup', ['batch.site'], ['MCHA.WERKS'], t('One SAP plant per site')],
      ['Item', t('Weight'), 'direct', ['batch.weight_kg'], ['MSEG.MENGE'], t('In kilograms')],
    ]],
    ['IF-FROMAGE-014', t('Shop price'), 'La Boutique du Fromage', [
      ['Head', t('Price list'), 'lookup', ['KNVV.PLTYP'], ['price_list.store'], t('Retail or trade storefront')],
      ['Item', t('Product'), 'direct', ['A004.MATNR'], ['price.sku'], null],
      ['Item', t('Price including tax'), 'merge', ['KONP.KBETR', 'KONP.MWSK1'], ['price.amount'], t('Net price plus VAT for the retail shop, net price for the trade shop')],
      ['Item', t('Currency'), 'default', [], ['price.currency'], t('Always EUR')],
    ]],
    ['IF-FROMAGE-015', t('Payment order'), BANK, [
      ['Head', t('Payment date'), 'merge', ['REGUH.ZALDT', ['PaymentBatch.CloseDate', EXPENSES]], ['PmtInf.ReqdExctnDt'], t('The date given by the system that sends the payment')],
      ['Head', t('Paying account'), 'lookup', ['REGUH.HBKID'], ['PmtInf.DbtrAcct.Id.IBAN'], t('The IBAN of the company that pays')],
      ['Item', t('Beneficiary'), 'merge', ['REGUH.NAME1', ['Payee.FullName', EXPENSES]], ['CdtTrfTxInf.Cdtr.Nm'], t('Supplier or employee')],
      ['Item', t('Amount'), 'merge', ['REGUH.RWBTR', ['Payee.AmountDue', EXPENSES]], ['CdtTrfTxInf.Amt.InstdAmt'], t('One transfer per beneficiary')],
    ]],
    ['IF-FROMAGE-016', t('Invoice'), INVOICING, [
      ['Head', t('Invoice number'), 'direct', ['VBRK.VBELN'], ['ExchangedDocument.ID'], null],
      ['Head', t('Customer company number'), 'lookup', ['KNA1.STCD1'], ['BuyerTradeParty.SpecifiedLegalOrganization.ID'], t('SIREN number, required on every invoice in France')],
      ['Item', t('VAT rate'), 'lookup', ['VBRP.MWSK1'], ['ApplicableTradeTax.RateApplicablePercent'], t('5.5 % for cheese, 20 % for accessories')],
      ['Item', t('Net amount'), 'direct', ['VBRP.NETWR'], ['LineTotalAmount'], null],
    ]],
    ['IF-FROMAGE-017', t('Shipping notice'), CARRIER, [
      ['Head', t('Delivery number'), 'direct', ['LIKP.VBELN'], ['BGM.1004'], null],
      ['Head', t('Transport temperature'), 'default', [], ['TMP.6246'], t('4 °C, except soft cheeses at 2 °C')],
      ['Item', t('Number of pallets'), 'direct', ['VEKP.ANZPK'], ['PAC.7224'], null],
    ]],
    ['IF-FROMAGE-017', t('Batch shipped'), TRACEABILITY, [
      ['Head', t('Delivery number'), 'direct', ['LIKP.VBELN'], ['delivery.reference'], null],
      ['Item', t('Batch number'), 'direct', ['LIPS.CHARG'], ['delivery.batch'], t('Links each delivery to its production batch')],
    ]],
    ['IF-FROMAGE-018', t('Order'), SAP, [
      ['Head', t('Order number'), 'direct', ['order.number'], ['VBAK.BSTNK'], null],
      ['Head', t('Distributor'), 'lookup', ['order.account_id'], ['VBAK.KUNNR'], t('SAP customer number of the portal account')],
      ['Item', t('Product'), 'direct', ['line.sku'], ['VBAP.MATNR'], null],
      ['Item', t('Quantity'), 'direct', ['line.quantity'], ['VBAP.KWMENG'], t('In cases')],
    ]],
    ['IF-FROMAGE-019', t('Employee pay'), PAYROLL, [
      ['Head', t('Employee number'), 'direct', ['Worker.Employee_ID'], ['employee.number'], null],
      ['Item', t('Base salary'), 'direct', ['Compensation.Base_Pay'], ['pay.base'], null],
      ['Item', t('Days of absence'), 'merge', ['Absence.Paid_Days', 'Absence.Sick_Days'], ['pay.absence_days'], t('One line per type of absence')],
    ]],
  ];
}

/** Sends a change of an interface: its preview, then the change with the preview's fingerprint. */
export async function changeInterface({ apiPost }, command) {
  const { fingerprint } = await apiPost('/interfaces/changes/preview', { command });
  return apiPost('/interfaces/changes/apply', { command, fingerprint });
}

/** The inputs, the outputs and the direct flows of an interface, with the application of each. */
const legsOf = async (loader, id) => (await loader.apiGet(`/interfaces/${id}/flow`)).legs;
/** The flow of an application: an extraction by its source, an output by its destination. */
const legOf = (legs, type, appId) => legs.find((leg) => leg.leg_type === type
  && (type === 'extract' ? leg.source_application_id : leg.target_application_id) === appId);

/** The interface with every input and output of its story, created or completed. */
async function ensureFlows(loader, spec) {
  const { apiPost, apiPatch, appIdByName, t } = loader;
  const app = new Map();
  for (const name of [...spec.sources, ...spec.targets, ...(spec.middleware ? [spec.middleware] : [])]) app.set(name, await appIdByName(name));
  const { code, sources, targets, middleware, flows, instances, process, ...fields } = spec;
  let id = await loader.interfaceIdByCode(code);
  if (!id) {
    ({ id } = await apiPost('/interfaces', {
      ...fields, interface_id: code, lifecycle: 'active', source_application_id: app.get(sources[0]), target_application_id: app.get(targets[0]),
      integration_route_type: middleware ? 'via_middleware' : 'direct', middleware_application_ids: middleware ? [app.get(middleware)] : [],
      business_process_id: await loader.processIdByName(t(process)),
    }));
    const legs = await legsOf(loader, id);
    await apiPatch(`/interfaces/${id}/legs`, { items: legs.flatMap((leg) => {
      const flow = flows.find(([type]) => type === leg.leg_type);
      return flow ? [{ id: leg.id, ...flow[2] }] : [];
    }) });
  }
  // The first source and the first destination come with the interface; the others are added to it.
  let legs = await legsOf(loader, id);
  for (const [type, name, settings] of flows) {
    const first = type === 'extract' ? sources[0] : targets[0];
    if (name === first || legOf(legs, type, app.get(name))) continue;
    const others = legs.filter((leg) => leg.leg_type === (type === 'extract' ? 'load' : 'extract')).map((leg) => leg.id);
    await changeInterface(loader, {
      operation: 'edit_flow', interface_id: id, leg_id: null, leg_type: type, flow_label: null,
      source_application_id: type === 'extract' ? app.get(name) : null, target_application_id: type === 'load' ? app.get(name) : null,
      from_relay_id: type === 'load' ? app.get(middleware) : null, to_relay_id: type === 'extract' ? app.get(middleware) : null,
      ...(type === 'extract' ? { input_ids: [], output_ids: others } : { input_ids: others }), ...settings,
    });
    legs = await legsOf(loader, id);
  }
  return id;
}

/** The leg of a flow: the only one of its type, else the one of the application named. */
function legFor(legs, type, appId) {
  const typed = legs.filter((leg) => leg.leg_type === type);
  return typed.length === 1 ? typed[0] : legOf(typed, type, appId);
}

async function ensureInstances(loader, id, spec, connections) {
  const existing = (await loader.apiGet(`/interfaces/${id}?include=instances`)).instances ?? [];
  const legs = await legsOf(loader, id);
  for (const { environment, flows } of spec.instances) {
    if (existing.some((instance) => instance.environment === environment)) continue;
    const bindings = [];
    for (const { leg, from, to, job: { on, ...job } } of flows) {
      const outer = leg === 'extract' ? from : to;
      bindings.push({
        interface_leg_id: legFor(legs, leg, await loader.appIdByName(outer)).id,
        source_instance_id: await loader.instanceIdByAppEnv(from, environment),
        target_instance_id: await loader.instanceIdByAppEnv(to, environment),
        status: 'active',
        jobs: [{ ...job, runner_instance_id: await loader.instanceIdByAppEnv(on, environment) }],
      });
    }
    const { usages } = await changeInterface(loader, {
      operation: 'edit_instance', change: { operation: 'create_instance', interface_id: id, environment, bindings },
    });
    for (const [index, binding] of bindings.entries()) {
      const usage = usages.find((row) => ['interface_leg_id', 'source_instance_id', 'target_instance_id'].every((key) => row[key] === binding[key]));
      for (const ref of flows[index].over ?? []) {
        await loader.apiPost(`/interface-bindings/${usage.id}/connection-links`, { connection_id: connections.get(ref), notes: null });
      }
    }
  }
}

/** Creates the interfaces with the partners. `connections`: the ids of 23-connections.csv by ref. */
export async function ensurePartnerInterfaces(loader, connections) {
  for (const spec of partnerInterfaces(loader.t)) {
    await ensureInstances(loader, await ensureFlows(loader, spec), spec, connections);
  }
  loader.ok('Interfaces with the partners ensured');
}

/** Writes the messages and their rules. A message already there is left as it is. */
export async function ensureInterfaceMessages(loader) {
  const { t, apiGet, getAll, warn, ok } = loader;
  for (const [code, name, receiver, rules] of interfaceMessages(t)) {
    const id = await loader.interfaceIdByCode(code);
    if (!id) {
      warn(`Message '${name}' not written: interface '${code}' is missing`);
      continue;
    }
    if ((await getAll(`/interfaces/${id}/mapping-sets`)).some((set) => set.name === name)) continue;
    const legs = await legsOf(loader, id);
    const target = legFor(legs, legs.some((leg) => leg.leg_type === 'load') ? 'load' : 'direct', await loader.appIdByName(receiver));
    const sourceOf = async (appName) => (target.leg_type === 'direct' ? target
      : appName ? legOf(legs, 'extract', await loader.appIdByName(appName)) : legs.find((leg) => leg.leg_type === 'extract'));
    await changeInterface(loader, { operation: 'edit_message', interface_id: id,
      change: { action: 'create', name, route: { output_leg_id: target.id, interface_instance_id: null } } });
    const set = (await getAll(`/interfaces/${id}/mapping-sets`)).find((item) => item.name === name);
    const groups = await getAll(`/interfaces/mapping-sets/${set.id}/groups`);
    for (const [index, [group, title, operation, from, to, remarks]] of rules.entries()) {
      const { revision_number: revision } = await apiGet(`/interfaces/mapping-sets/${set.id}`);
      const sources = [];
      for (const field of from) sources.push((await sourceOf(Array.isArray(field) ? field[1] : null)).id);
      await changeInterface(loader, { operation: 'edit_mapping', interface_id: id, mapping_set_id: set.id, rule_id: null, revision,
        field_legs: { source: sources, target: to.map(() => target.id), place: null },
        value: { title, rule_key: null, group_id: groups.find((item) => item.title === group)?.id ?? null, order_index: index + 1,
          lifecycle: 'active', applies_to_leg_id: null, environment_scope: null, operation_kind: operation,
          source_bindings: from.map((field) => ({ path: Array.isArray(field) ? field[0] : field })), target_bindings: to.map((path) => ({ path })),
          condition_text: null, business_rule_text: null, middleware_rule_text: null, remarks,
          example_input: null, example_output: null, implementation_status: null, test_status: null } });
    }
  }
  ok('Interface messages ensured');
}
