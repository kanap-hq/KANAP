import * as assert from 'node:assert/strict';
import { deploymentLabel, deploymentOfCompany, type LabelledDeployment } from '../deployment-label';

// The label of a deployment and "the deployment of company A" (`deployment-label.ts`).

const A = { id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Fromage & Co SA' };
const B = { id: 'bbbbbbbb-0000-4000-8000-000000000002', name: 'Atelier du Nord' };
const C = { id: 'cccccccc-0000-4000-8000-000000000003', name: 'Cave de Brest' };

const dep = (id: string, environment: string, companies: LabelledDeployment['companies'], name: string | null = null): LabelledDeployment => ({ id, environment, name, companies });

function testLabelPieces() {
  const alone = dep('1', 'prod', [A]);
  assert.deepEqual(deploymentLabel(alone, [alone, dep('2', 'qa', [])]), { environment: 'prod', name: null, companies: [A], shared: false, alone: true });

  const europe = dep('1', 'prod', [A, B], '  Europe ');
  const shared = dep('2', 'prod', []);
  const all = [europe, shared];
  assert.deepEqual(deploymentLabel(europe, all), { environment: 'prod', name: 'Europe', companies: [B, A], shared: false, alone: false }, 'companies sorted by name, whole');
  assert.deepEqual(deploymentLabel(shared, all), { environment: 'prod', name: null, companies: [], shared: true, alone: false });
}

function testDeploymentOfCompany() {
  const appCompanies = [A.id, B.id, C.id];
  const shared = dep('s', 'prod', []);
  const europe = dep('e', 'prod', [A, B], 'Europe');
  const north = dep('n', 'prod', [B]);
  const qa = dep('q', 'qa', [A]);
  const all = [shared, europe, north, qa];
  const of = (companyId: string, environment = 'prod', list = all) => deploymentOfCompany(list, { environment, companyId, applicationCompanyIds: appCompanies });

  assert.deepEqual(of(B.id), { kind: 'one', deployment: north }, 'the smallest set serving B');
  assert.deepEqual(of(A.id.toUpperCase()), { kind: 'one', deployment: europe }, 'A: Europe (2) before the shared one (3)');
  assert.deepEqual(of(C.id), { kind: 'one', deployment: shared }, 'C: only the shared one serves it');
  assert.deepEqual(of(A.id, 'qa'), { kind: 'one', deployment: qa });
  assert.deepEqual(of(C.id, 'dev'), { kind: 'none' });
  const twin = dep('t', 'prod', [B], 'Secours');
  assert.deepEqual(of(B.id, 'prod', [...all, twin]), { kind: 'tie', candidates: [north, twin] }, 'two of the same size: the caller asks');
  // A company outside the application: the shared deployment does not serve it.
  assert.deepEqual(deploymentOfCompany([shared], { environment: 'prod', companyId: C.id, applicationCompanyIds: [A.id] }), { kind: 'none' });
}

testLabelPieces();
testDeploymentOfCompany();
console.log('deployment-label.spec: ok');
