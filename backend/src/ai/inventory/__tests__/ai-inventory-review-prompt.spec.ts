import * as assert from 'node:assert/strict';
import { ASK_PERSON, SET_ASIDE } from '../../../inventory/inventory-lists.service';
import { readAnswers, type Batch, type ServerQuestion, type SoftwareQuestion } from '../ai-inventory-review.prompt';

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

function serverAnswer(name: string, answer: string, fqdn: string | null = name): string | null {
  const item = { id: 'one', name, fqdn, os: null, candidates: [{ choice: 'key-1', name: 'bdx-erp' }], choices: ['key-1', ASK_PERSON] } as unknown as ServerQuestion;
  return read({ kind: 'servers', items: [item] }, answer);
}

function read(batch: Batch, answer: string, kind?: string): string | null {
  const { answers, missing } = readAnswers(batch, { answers: [{ n: 1, why: 'Because.', answer, kind }] });
  assert.equal(answers.length + missing.length, 1);
  return answers[0]?.choice ?? null;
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
  for (const kind of ['driver', 'update', 'language_pack', 'library']) assert.equal(softwareAnswer('Fabrikam Database 2008R2Plus SSL', product, 'aside', kind), SET_ASIDE, kind);
  // It could be an edition of the product of the same publisher.
  for (const kind of ['plugin', 'installer', 'bundled_part', 'other', undefined]) assert.equal(softwareAnswer('Fabrikam Database 2008R2Plus SSL', product, 'aside', kind), ASK_PERSON, kind);
  assert.equal(softwareAnswer('Fabrikam Database', [{ name: 'Fabrikam Database', exact_name: true }], 'aside', 'library'), ASK_PERSON);
  // The very name of a product, whoever publishes it: Java, bought since.
  assert.equal(softwareAnswer('Java(TM)', [{ name: 'Fabrikam Java', same_publisher: false }], 'aside', 'library'), ASK_PERSON);
  assert.equal(softwareAnswer('Fabrikam Shim', [{ name: 'Shim', same_publisher: false }], 'aside', 'bundled_part'), SET_ASIDE);
  // No candidate is no reason: a component is named.
  assert.equal(softwareAnswer('Fabrikam Shim', [], 'aside'), ASK_PERSON);
  assert.equal(softwareAnswer('Fabrikam Shim', [], 'aside', 'constructor'), ASK_PERSON);
}

function testAServerOfAnotherEnvironment() {
  assert.equal(serverAnswer('bdx-erp.corp.example.com', 'c1'), 'key-1');
  for (const fqdn of ['bdx-erp.dev.example.com', 'bdx-erp.QA2.example.com', 'bdx-erp.corp.preprod.example.com']) {
    assert.equal(serverAnswer(fqdn, 'c1'), ASK_PERSON, fqdn);
    assert.equal(serverAnswer(fqdn, 'c1', null), ASK_PERSON, `${fqdn}, given as its name`);
  }
  // The extension of the domain says nothing.
  assert.equal(serverAnswer('bdx-erp.example.test', 'c1'), 'key-1');
  // A machine is never set aside by him.
  assert.equal(serverAnswer('bdx-erp.corp.example.com', 'aside'), ASK_PERSON);
}

function testANameAloneIsNoProduct() {
  assert.equal(softwareAnswer('Orion', [{ name: 'Orion', exact_name: true, same_publisher: null }], 'c1', undefined, { publisher: null }), ASK_PERSON);
}

function testWhatIsNoAnswer() {
  for (const answer of ['c2', 'c0', 'key-1', 'create', '']) assert.equal(softwareAnswer('Fabrikam Backup', [{ name: 'Fabrikam Backup' }], answer), null, answer);
}

for (const test of [testAnAgentIsNoServer, testAClientIsNoServer, testANameAloneIsNoProduct, testWhatIsSetAside, testAServerOfAnotherEnvironment, testWhatIsNoAnswer]) {
  test();
  console.log(`ok ${test.name}`);
}
