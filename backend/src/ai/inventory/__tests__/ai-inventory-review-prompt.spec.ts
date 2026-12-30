import * as assert from 'node:assert/strict';
import { ASK_PERSON, SET_ASIDE } from '../../../inventory/inventory-lists.service';
import { payloadOf, readAnswers, suggestion, type Answered, type Batch, type ServerQuestion, type SoftwareQuestion } from '../ai-inventory-review.prompt';

/** The doubts the server settles whatever the model says: each of these answers would be wrong for some names. */
type Known = { name: string; same_publisher?: boolean | null; exact_name?: boolean };

function softwareAnswer(name: string, candidates: Known[], answer: string, kind?: string, more: object = {}): string | null {
  const item = {
    id: 'one', name, publisher: 'Contoso', versions: [], platforms: [], reason: 'name_close',
    candidates: candidates.map((known, at) => ({ kind: 'catalog', same_publisher: true, exact_name: false, ...known, choice: `key-${at + 1}` })),
    choices: [...candidates.map((_, at) => `key-${at + 1}`), SET_ASIDE, ASK_PERSON], ...more,
  } as unknown as SoftwareQuestion;
  return read({ kind: 'software', items: [item] }, answer, kind);
}

function serverAnswer(name: string, answer: string, fqdn: string | null = name, os: string | null = null, recorded: string | null = null): string | null {
  const item = { id: 'one', name, fqdn, os: os ? { name: os } : null, candidates: [{ choice: 'key-1', name: 'bdx-erp', operating_system: recorded }], choices: ['key-1', ASK_PERSON] } as unknown as ServerQuestion;
  return read({ kind: 'servers', items: [item] }, answer);
}

function read(batch: Batch, answer: string, kind?: string): string | null {
  const { answers, missing } = readAnswers(batch, { answers: [{ n: 1, why: 'Because.', answer, kind }] });
  assert.equal(answers.length + missing.length, 1);
  last = answers[0] ?? null;
  // One in doubt is not taken: a person confirms it.
  return last?.doubt ? ASK_PERSON : last?.choice ?? null;
}

/** The answer read last, with the doubt that keeps it from being taken. */
let last: Answered | null = null;
const suggested = () => [last?.choice, last?.doubt];

/** The CVE list names Postman without its publisher: the inventory gives one, and the question must not say otherwise. */
function testAPublisherTheListLeavesOut() {
  const asked = (candidate: object) => {
    const item = { id: 'one', name: 'Postman', publisher: 'Postman', versions: [], platforms: [], reason: 'publisher_differs', candidates: [{ kind: 'cve_name', name: 'Postman', choice: 'key-1', ...candidate }], choices: ['key-1', ASK_PERSON] } as unknown as SoftwareQuestion;
    return (payloadOf({ kind: 'software', items: [item] }) as { software: Array<{ question: string }> }).software[0].question;
  };
  assert.match(asked({ editor: null }), /published without its publisher, the inventory gives one/);
  assert.match(asked({ editor: 'Contoso' }), /the publisher is not the one of the product/);
}

function testAnAgentIsNoServer() {
  assert.equal(softwareAnswer('Fabrikam Backup 12', [{ name: 'Fabrikam Backup' }], 'c1'), 'key-1');
  for (const role of ['Agent', 'Client', 'Console', 'Viewer', 'Plug-in', 'ODBC Connector', 'Remote Probe']) {
    assert.equal(softwareAnswer(`Fabrikam Backup ${role}`, [{ name: 'Fabrikam Backup' }], 'c1'), ASK_PERSON, role);
  }
  assert.equal(softwareAnswer('Fabrikam Backup Agents', [{ name: 'Fabrikam Backup Agent' }], 'c1'), 'key-1');
  assert.equal(softwareAnswer('Fabrikam Backup', [{ name: 'Fabrikam Backup Agent' }], 'c1'), ASK_PERSON);
}

function testAClientIsNoServer() {
  const linked = (platforms: string[], candidate = 'Nextcloud') => softwareAnswer('Nextcloud', [{ name: candidate, exact_name: true }], 'c1', undefined, { reason: 'client', platforms });
  assert.equal(linked(['Debian 12']), 'key-1');
  for (const platforms of [['Windows Server 2022'], ['Debian 12', 'Microsoft Windows Server 2019'], []]) {
    assert.equal(linked(platforms), ASK_PERSON);
    assert.equal(linked(platforms, 'Nextcloud Desktop Client'), 'key-1');
  }
}

function testWhatIsSetAside() {
  const product = [{ name: 'Fabrikam Database' }];
  const named = { driver: 'ODBC Driver', update: 'Hotfix 3', language_pack: 'Language Pack', library: 'Client Libraries' };
  for (const [kind, words] of Object.entries(named)) assert.equal(softwareAnswer(`Fabrikam Database ${words}`, product, 'aside', kind), SET_ASIDE, kind);
  // It could be an edition of the product of the same publisher.
  for (const kind of ['plugin', 'installer', 'bundled_part', 'other', undefined]) assert.equal(softwareAnswer('Fabrikam Database Plug-in Installer', product, 'aside', kind), ASK_PERSON, kind);
  assert.equal(softwareAnswer('Fabrikam Shim Plug-in', [{ name: 'Shim', same_publisher: false }], 'aside', 'plugin'), SET_ASIDE);
  assert.equal(softwareAnswer('Fabrikam Database', [{ name: 'Fabrikam Database', exact_name: true }], 'aside', 'library'), ASK_PERSON);
  // The very name of a product, whoever publishes it.
  assert.equal(softwareAnswer('Update(TM)', [{ name: 'Fabrikam Update', same_publisher: false }], 'aside', 'update'), ASK_PERSON);
  // No candidate is no reason: a component is named, by the model and by its own name.
  assert.equal(softwareAnswer('Fabrikam Library', [], 'aside', 'library'), SET_ASIDE);
  assert.equal(softwareAnswer('Fabrikam Library', [], 'aside'), ASK_PERSON);
  assert.equal(softwareAnswer('Fabrikam Library', [], 'aside', 'constructor'), ASK_PERSON);
  for (const kind of Object.keys(named)) assert.equal(softwareAnswer('Fabrikam Shim', [], 'aside', kind), ASK_PERSON, kind);
  assert.equal(softwareAnswer('Fabrikam Patch Manager', [], 'aside', 'update'), ASK_PERSON, 'a tool that patches');
}

function testWhatOthersRunOnIsAProduct() {
  for (const name of ['Contoso JRE 17 Library', 'Contoso jdk8u402 Libraries', 'Java 8 Update 401', 'OpenJDK Library', 'Contoso Runtime Library', 'Contoso Run-time Driver', 'Bibliothèque d’exécution Contoso']) {
    for (const kind of ['library', 'update', 'driver']) assert.equal(softwareAnswer(name, [], 'aside', kind), ASK_PERSON, name);
  }
}

function testAnotherPublisher() {
  const linked = (name: string, candidate: object) => softwareAnswer(name, [{ name: 'Orion Suite', same_publisher: false, ...candidate }], 'c1');
  assert.equal(linked('Orion Suite', { editor: 'Northwind' }), 'key-1', 'bought, under its name');
  assert.equal(linked('Northwind Orion', { editor: 'Northwind' }), 'key-1');
  for (const name of ['Menhir Remote Suite', 'Menhir', 'Orion Suite Menhir']) assert.equal(linked(name, { editor: 'Northwind' }), ASK_PERSON, name);
  assert.equal(linked('Menhir Suite', { editor: null, same_publisher: null }), ASK_PERSON, 'a publisher nobody knows');
  assert.equal(softwareAnswer('Orion Suite Agent', [{ name: 'Orion Suite Agent', same_publisher: false }], 'c1'), 'key-1');
}

function testAServerOfAnotherEnvironment() {
  assert.equal(serverAnswer('bdx-erp.corp.example.com', 'c1'), 'key-1');
  for (const domain of ['dev.example.com', 'QA2.example.com', 'corp.preprod.example.com', 'dev', 'lab', 'example.test', 'formation.example.com', 'hors-prod.example.com', 'horsprod.example.com', 'dev-paris.example.com', 'paris-dev2.example.com', 'preproduction.example.com', 'préproduction.example.com', 'non-prod.example.com']) {
    assert.equal(serverAnswer(`bdx-erp.${domain}`, 'c1'), ASK_PERSON, domain);
    assert.equal(serverAnswer(`bdx-erp.${domain}`, 'c1', null), ASK_PERSON, `${domain}, given as its name`);
  }
  for (const domain of ['production.example.com', 'devoteam.example.com', 'integral.example.com']) assert.equal(serverAnswer(`bdx-erp.${domain}`, 'c1'), 'key-1', domain);
  // A machine is never set aside by him.
  assert.equal(serverAnswer('bdx-erp.corp.example.com', 'aside'), null);
}

function testAServerOfAnotherSystem() {
  const on = (machine: string | null, record: string | null) => serverAnswer('bdx-erp.corp.example.com', 'c1', undefined, machine, record);
  assert.equal(on('Microsoft Windows Server 2022 Standard', 'Ubuntu 22.04'), ASK_PERSON);
  assert.equal(on('Red Hat Enterprise Linux 9', 'Windows Server'), ASK_PERSON);
  assert.equal(on('Debian GNU/Linux 12', 'Ubuntu'), 'key-1');
  for (const [machine, record] of [['Windows Server 2022', null], [null, 'Debian'], ['Some appliance', 'Debian']]) assert.equal(on(machine, record), 'key-1');
}

function testANameAloneIsNoProduct() {
  assert.equal(softwareAnswer('Orion', [{ name: 'Orion', exact_name: true, same_publisher: null }], 'c1', undefined, { publisher: null }), ASK_PERSON);
}

function testWhatIsNoAnswer() {
  for (const answer of ['c2', 'c0', 'key-1', 'create', '']) assert.equal(softwareAnswer('Fabrikam Backup', [{ name: 'Fabrikam Backup' }], answer), null, answer);
}

/** What a guard refuses keeps the choice, and why it is not taken; what the model leaves to a person keeps nothing. */
function testWhatIsSuggested() {
  const backup = [{ name: 'Fabrikam Backup' }];
  const cases: Array<[() => unknown, string, string]> = [
    [() => softwareAnswer('Fabrikam Backup Agent', backup, 'c1'), 'key-1', 'role'],
    [() => softwareAnswer('Fabrikam Backup', backup, 'c1', undefined, { publisher: null }), 'key-1', 'no_publisher'],
    [() => softwareAnswer('Menhir', [{ name: 'Orion Suite', same_publisher: false }], 'c1'), 'key-1', 'publisher'],
    [() => softwareAnswer('Fabrikam Backup', backup, 'c1', undefined, { reason: 'client', platforms: [] }), 'key-1', 'client'],
    [() => softwareAnswer('Contoso JRE 17 Library', [], 'aside', 'library'), SET_ASIDE, 'runtime'],
    [() => softwareAnswer('Fabrikam Backup', backup, 'aside', 'library'), SET_ASIDE, 'known_product'],
    [() => softwareAnswer('Fabrikam Shim', [], 'aside', 'library'), SET_ASIDE, 'kind'],
    [() => softwareAnswer('Fabrikam Database Plug-in', [{ name: 'Fabrikam Database' }], 'aside', 'plugin'), SET_ASIDE, 'edition'],
    [() => serverAnswer('bdx-other.corp.example.com', 'c1'), 'key-1', 'other_name'],
    [() => serverAnswer('bdx-erp.dev.example.com', 'c1'), 'key-1', 'environment'],
    [() => serverAnswer('bdx-erp.corp.example.com', 'c1', undefined, 'Windows Server 2022', 'Debian 12'), 'key-1', 'system'],
  ];
  for (const [ask, choice, doubt] of cases) {
    assert.equal(ask(), ASK_PERSON, doubt);
    assert.deepEqual(suggested(), [choice, doubt]);
  }
  softwareAnswer('Fabrikam Backup', backup, 'person');
  assert.deepEqual(suggested(), [ASK_PERSON, undefined]);

  const answer = { id: 'one', choice: 'key-1', why: 'It is the same product.' };
  assert.deepEqual(suggestion(answer, 'publisher', 'en'), { id: 'one', choice: ASK_PERSON, why: 'Suggested, to confirm (another publisher): It is the same product.', suggested: { choice: 'key-1', doubt: 'publisher' } });
  assert.equal(suggestion(answer, 'environment', 'fr').why, 'Suggéré, à confirmer (peut être une machine de test) : It is the same product.');
  assert.deepEqual(suggestion(answer, 'client', 'en'), { id: 'one', choice: ASK_PERSON, why: 'May be the client, not the server.' }, 'a client suggests nothing');
  assert.equal(suggestion({ ...answer, why: 'x'.repeat(500) }, 'publisher', 'de').why.length, 500);
}

/** The type is one of three, for a product nobody has a record of; a utility without a candidate is always confirmed by a person. */
function testTypes() {
  const typed = (type: string | undefined, kind = 'catalog') => {
    const item = { id: 'one', name: 'Fabrikam Backup', publisher: 'Contoso', versions: [], platforms: [], reason: 'name_close', candidates: [{ kind, name: 'Fabrikam Backup', same_publisher: true, exact_name: true, choice: 'key-1' }], choices: ['key-1', SET_ASIDE, ASK_PERSON] } as unknown as SoftwareQuestion;
    return readAnswers({ kind: 'software', items: [item] }, { answers: [{ n: 1, why: 'Because.', answer: 'c1', type }] }).answers[0].type;
  };
  assert.deepEqual([typed('utility'), typed(' Application '), typed('gadget'), typed(undefined), typed('utility', 'technology')], ['utility', 'application', undefined, undefined, undefined]);
  assert.equal(softwareAnswer('Fabrikam Zip', [], 'utility', undefined, { choices: ['utility', SET_ASIDE, ASK_PERSON] }), ASK_PERSON);
  assert.deepEqual(suggested(), ['utility', 'no_product']);
  assert.equal(softwareAnswer('Fabrikam Zip', [{ name: 'Fabrikam' }], 'utility'), null, 'with a candidate it is no answer');
  assert.deepEqual(suggestion({ id: 'one', choice: 'utility', why: 'An archive tool.' }, 'no_product', 'fr'), { id: 'one', choice: ASK_PERSON, why: 'An archive tool.', suggested: { choice: 'utility', doubt: 'no_product' } });
}

for (const test of [testTypes, testWhatIsSuggested, testAnAgentIsNoServer, testAClientIsNoServer, testANameAloneIsNoProduct, testWhatIsSetAside, testWhatOthersRunOnIsAProduct, testAnotherPublisher, testAServerOfAnotherEnvironment, testAServerOfAnotherSystem, testWhatIsNoAnswer, testAPublisherTheListLeavesOut]) {
  test();
  console.log(`ok ${test.name}`);
}
