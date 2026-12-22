import * as assert from 'node:assert/strict';
import { writeListExport } from '../../common/csv/list-export';
import { INTERFACE_FILE_HEADERS, INTERFACE_FILE_ROW_TYPES, interfaceFileColumnUse, interfaceFileRow } from '../interface-file-columns';
import {
  readDeploymentDesignation, readDesignation, readDesignationList, writeDeploymentDesignation, writeDesignationList,
} from '../interface-file-designations';
import { assertInterfaceFileSize } from '../interface-file-export';

// The interface file without a database: its columns, the designations written and read back, and the
// example of an extraction serving two environments written in the format.

const HEADER = 'row_type,ref,interface,business_code,name,business_purpose,interface_type,data_category,source_application,target_application,route_type,'
  + 'middleware_applications,lifecycle,leg_type,definition,trigger_type,integration_pattern,data_format,job_name,'
  + 'business_application,middleware_application,configuration,instance,environment,companies,source_deployment,'
  + 'target_deployment,source_environment,target_environment,source_endpoint,target_endpoint,trigger_details,env_job_name,'
  + 'authentication_mode,monitoring_url,env_notes,status,integration_tool,connection,notes';

function columns() {
  assert.equal(INTERFACE_FILE_HEADERS.join(','), HEADER);
  assert.equal(INTERFACE_FILE_HEADERS.length, 40);
  for (const type of INTERFACE_FILE_ROW_TYPES) assert.equal(interfaceFileColumnUse('row_type', type), 'required');
  assert.deepEqual(INTERFACE_FILE_ROW_TYPES.filter((type) => interfaceFileColumnUse('ref', type)), ['interface', 'leg', 'definition', 'configuration', 'instance']);
  assert.equal(interfaceFileColumnUse('source_deployment', 'configuration'), 'required');
  assert.equal(interfaceFileColumnUse('source_deployment', 'usage'), 'optional');
  assert.equal(interfaceFileColumnUse('connection', 'usage'), null);
  // An unknown column, inherited names included, is none, and a row refuses it by name.
  for (const column of ['colour', 'toString', 'constructor', '__proto__']) {
    assert.equal(interfaceFileColumnUse(column, 'usage'), null, column);
    assert.throws(() => interfaceFileRow('usage', { [column]: 'x' } as any), (error: Error) => !(error instanceof TypeError)
      && error.message === `A usage row has no ${column} column.`, column);
  }
  // A row fills only the columns its type carries; blank values elsewhere are allowed.
  assert.throws(() => interfaceFileRow('usage', { connection: 'CONN-1' }), /A usage row has no connection column/);
  assert.equal(interfaceFileRow('usage', { connection: null, name: '' }).filter(Boolean).join(), 'usage');
}

function designations() {
  assert.deepEqual(readDesignation('interface', ' INT-31 '), { number: 31 });
  assert.deepEqual(readDesignation('interface', 'IF-001'), { text: 'IF-001' });
  assert.deepEqual(readDesignation('application', 'app-4'), { number: 4 });
  assert.deepEqual(readDesignation('application', 'Hub'), { text: 'Hub' });
  assert.deepEqual(readDesignation('company', 'COMP-4'), { number: 4 });
  assert.deepEqual(readDesignation('connection', 'CONN-12'), { number: 12 });
  assert.equal(readDesignation('connection', 'Orders link'), null);
  assert.equal(readDesignation('application', '  '), null);

  // Lists: references, or names whose separator is escaped.
  assert.equal(writeDesignationList(['APP-7', 'APP-8']), 'APP-7|APP-8');
  assert.deepEqual(readDesignationList('application', 'APP-7|APP-8'), [{ number: 7 }, { number: 8 }]);
  const names = writeDesignationList(['North|South', 'C:\\temp']);
  assert.equal(names, 'North\\|South|C:\\\\temp');
  assert.deepEqual(readDesignationList('company', names), [{ text: 'North|South' }, { text: 'C:\\temp' }]);
  assert.deepEqual(readDesignationList('company', ''), []);

  // Deployments: the application, then the notation of the applications file, escapes included.
  assert.equal(writeDeploymentDesignation('APP-4', 'prod', null, []), 'APP-4 prod');
  const written = writeDeploymentDesignation('APP-9', 'prod', 'East/West: 1', [
    { name: 'Armor; SA', item_number: 3, homonym: false },
    { name: 'Brittany', item_number: 4, homonym: true },
    { name: 'COMP-2', item_number: 7, homonym: false },
  ]);
  assert.equal(written, 'APP-9 prod/East\\/West\\: 1:Armor\\; SA|COMP-4|COMP-7');
  assert.deepEqual(readDeploymentDesignation(written), {
    application: 9, environment: 'prod', name: 'East/West: 1', companies: [{ text: 'Armor; SA' }, { number: 4 }, { number: 7 }],
  });
  // Two companies of the same name: each deployment is written by its company's reference, and they read back apart.
  const [north, south] = [3, 5].map((item_number) => writeDeploymentDesignation('APP-9', 'prod', null, [{ name: 'Armor', item_number, homonym: true }]));
  assert.deepEqual([north, south], ['APP-9 prod:COMP-3', 'APP-9 prod:COMP-5']);
  assert.deepEqual([north, south].map((cell) => readDeploymentDesignation(cell)?.companies), [[{ number: 3 }], [{ number: 5 }]]);
  assert.deepEqual(readDeploymentDesignation('APP-4 pre prod/Night shift'), { application: 4, environment: 'pre_prod', name: 'Night shift', companies: [] });
  for (const cell of ['prod', 'APP-4', 'APP-4 staging', 'Hub prod', 'APP-4 prod:', 'APP-4 prod/', '']) {
    assert.equal(readDeploymentDesignation(cell), null, cell);
  }
}

/** One physical extraction (a shared definition and configuration) serving a production and a QA instance. */
function example() {
  const rows = [
    interfaceFileRow('definition', { ref: '#mvt', name: 'Patient movements', leg_type: 'extract', business_application: 'APP-4',
      middleware_application: 'APP-7', trigger_type: 'scheduled', integration_pattern: 'batch', data_format: 'hl7' }),
    interfaceFileRow('configuration', { ref: '#dpi-prod', definition: '#mvt', source_deployment: 'APP-4 prod', target_deployment: 'APP-7 prod' }),
    interfaceFileRow('leg', { interface: 'INT-31', leg_type: 'extract', definition: '#mvt' }),
    interfaceFileRow('instance', { ref: '#31-prod', interface: 'INT-31', environment: 'prod' }),
    interfaceFileRow('instance', { ref: '#31-qa', interface: 'INT-31', environment: 'qa' }),
    interfaceFileRow('usage', { instance: '#31-prod', leg_type: 'extract', configuration: '#dpi-prod' }),
    interfaceFileRow('usage', { instance: '#31-prod', leg_type: 'load', source_deployment: 'APP-7 prod', target_deployment: 'APP-9 prod/East:Armor SA|Brittany' }),
    interfaceFileRow('usage', { instance: '#31-qa', leg_type: 'extract', configuration: '#dpi-prod' }),
    interfaceFileRow('usage', { instance: '#31-qa', leg_type: 'load', source_deployment: 'APP-7 prod', target_deployment: 'APP-9 qa' }),
  ];
  const sheet = 'Interfaces';
  const file = writeListExport({ format: 'csv', language: 'fr', filename: 'interfaces.csv',
    sheetNames: { en: sheet, fr: sheet, de: sheet, es: sheet }, headers: INTERFACE_FILE_HEADERS, rows });
  assert.equal(file.rows, 9);
  assert.equal(file.content, `\uFEFF${HEADER.replace(/,/g, ';')}\n${[
'definition;#mvt;;;Patient movements;;;;;;;;;extract;;scheduled;batch;hl7;;APP-4;APP-7;;;;;;;;;;;;;;;;;;;',
'configuration;#dpi-prod;;;;;;;;;;;;;#mvt;;;;;;;;;;;APP-4 prod;APP-7 prod;;;;;;;;;;;;;',
'leg;;INT-31;;;;;;;;;;;extract;#mvt;;;;;;;;;;;;;;;;;;;;;;;;;',
'instance;#31-prod;INT-31;;;;;;;;;;;;;;;;;;;;;prod;;;;;;;;;;;;;;;;',
'instance;#31-qa;INT-31;;;;;;;;;;;;;;;;;;;;;qa;;;;;;;;;;;;;;;;',
'usage;;;;;;;;;;;;;extract;;;;;;;;#dpi-prod;#31-prod;;;;;;;;;;;;;;;;;',
'usage;;;;;;;;;;;;;load;;;;;;;;;#31-prod;;;APP-7 prod;APP-9 prod/East:Armor SA|Brittany;;;;;;;;;;;;;',
'usage;;;;;;;;;;;;;extract;;;;;;;;#dpi-prod;#31-qa;;;;;;;;;;;;;;;;;',
'usage;;;;;;;;;;;;;load;;;;;;;;;#31-qa;;;APP-7 prod;APP-9 qa;;;;;;;;;;;;;',
  ].join('\n')}\n`);
}

function size() {
  assertInterfaceFileSize(20_000);
  assert.throws(() => assertInterfaceFileSize(20_001), (error: any) => error.getResponse().code === 'INTERFACE_FILE_TOO_LARGE'
    && error.getResponse().params.max === '20000');
}

for (const [name, test] of [['columns', columns], ['designations', designations], ['example', example], ['size', size]] as const) {
  test();
  console.log(`ok - ${name}`);
}
