import 'dotenv/config';
import 'reflect-metadata';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { assert, progress, runRaceSpecs, sql, withRace } from '../../spend/__tests__/race-harness';
import { versionServices } from './application-version.fixtures';

/** Both orders of an edit and a version. The original and the copy diverge only after the version. */
async function editAndVersion(first: 'edit' | 'copy') {
  await withRace('version-edit', async (race) => {
    const { tenantId } = race;
    const { actor, hub, id, cell } = await race.seedWith(async (runner) => {
      const { manager } = runner;
      const route = await seedRoute(runner, tenantId);
      const person = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Edit' }, { applications: 'member' });
      const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const }, isAdmin: false };
      const { id: cell } = await services(manager).bindings.create(route.id, route.extract, tenantId, null, { manager });
      const [{ hub }] = await runner.query('SELECT application_id AS hub FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2',
        [tenantId, route.id]);
      return { actor, id: route.id, hub, cell };
    });
    const copy = await race.open('version'), edit = await race.open('edit');
    const startCopy = () => race.start(copy, async (manager) => {
      const { lifecycle } = versionServices(manager);
      const shown = await lifecycle.getInterfacesForMigration(hub, { manager, usageReader: actor });
      const interfaceVersions = Object.fromEntries(shown.map((row) => [row.id, row.fingerprint]));
      await lifecycle.createVersion(hub, {
        name: 'Hub 2', copyInstances: true, copyBindings: true, interfaceIds: [id], interfaceVersions,
      }, actor.userId, { manager, tenantId, usageReader: actor });
    });
    const startEdit = () => race.start(edit, async (manager) => {
      const { instances } = versionServices(manager);
      const command = { operation: 'update_binding', interface_binding_id: cell, jobs: [{ name: 'Nightly' }] };
      const { fingerprint } = await instances.preview(command, actor, { manager });
      await instances.apply(command, actor, { manager, fingerprint });
    });
    const gate = first === 'copy'
      ? race.gate(copy, { label: 'cloned', when: 'after', match: sql.insertInto('interface_bindings') })
      : race.gate(edit, { label: 'changed', when: 'after', match: sql.insertInto('interface_binding_jobs') });
    const a = first === 'copy' ? startCopy() : startEdit();
    assert.equal(await progress(a, { gate }), 'gated');
    const b = first === 'copy' ? startEdit() : startCopy();
    assert.equal(await progress(b, { party: first === 'copy' ? edit : copy }), 'blocked');
    gate.release();
    const [settledA, settledB] = await Promise.allSettled([a, b]);
    const [copied, edited] = first === 'copy' ? [settledA, settledB] : [settledB, settledA];
    assert.equal(edited.status, 'fulfilled');
    const rows = () => race.read(`SELECT b.id = $2 AS original, j.name AS job FROM interface_bindings b
      LEFT JOIN interface_binding_jobs c ON c.tenant_id = b.tenant_id AND c.binding_id = b.id LEFT JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id
      WHERE b.tenant_id = $1 ORDER BY 1 DESC`, [tenantId, cell]);
    if (first === 'edit') {
      // The wizard's selection was read before the edit committed: the version asks for a new review.
      assert.equal(copied.status, 'rejected');
      assert.equal((copied as PromiseRejectedResult).reason?.getResponse?.().code, 'INTERFACE_CHANGE_PREVIEW_CHANGED');
      assert.deepEqual(await rows(), [{ original: true, job: 'Nightly' }]);
      return;
    }
    assert.equal(copied.status, 'fulfilled');
    assert.deepEqual(await rows(), [{ original: true, job: 'Nightly' }, { original: false, job: null }], 'a later edit only changes the original');
  });
}

void runRaceSpecs('version of an interface being edited', [
  ['a version reviewed before a committed edit asks for a new review', () => editAndVersion('edit')],
  ['a later edit only changes the original', () => editAndVersion('copy')],
]);
