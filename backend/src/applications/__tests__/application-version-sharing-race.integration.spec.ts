import 'dotenv/config';
import 'reflect-metadata';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { assert, progress, runRaceSpecs, sql, withRace } from '../../spend/__tests__/race-harness';
import { versionServices } from './application-version.fixtures';

/** Both orders of a shared edit and a version. The original and the copy diverge only after the version. */
async function sharedEdit(first: 'edit' | 'copy') {
  await withRace('version-sharing', async (race) => {
    const { tenantId } = race;
    const { actor, hub, id, shared_leg_id } = await race.seedWith(async (runner) => {
      const { manager } = runner;
      const route = await seedRoute(runner, tenantId);
      const person = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Edit' }, { applications: 'member' });
      const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const }, isAdmin: false };
      const cell = await services(manager).bindings.create(route.id, route.extract, tenantId, null, { manager });
      const { sharing } = versionServices(manager);
      const command = { operation: 'promote_leg', name: 'Orders', interface_leg_id: route.extract.interface_leg_id, binding_ids: [cell.id] };
      const preview = await sharing.preview(command, actor, { manager });
      await sharing.apply(command, actor, { manager, fingerprint: preview.fingerprint });
      const [stored] = await runner.query(
        `SELECT d.middleware_application_id AS hub, d.id AS shared_leg_id FROM interface_shared_legs d
          JOIN interface_legs l ON l.tenant_id = d.tenant_id AND l.shared_leg_id = d.id WHERE d.tenant_id = $1 AND l.id = $2`,
        [tenantId, route.extract.interface_leg_id]);
      return { actor, id: route.id, hub: stored.hub, shared_leg_id: stored.shared_leg_id };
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
      const { sharing } = versionServices(manager);
      const command = { operation: 'update_shared_leg', shared_leg_id, job_name: 'Nightly' };
      const { fingerprint } = await sharing.preview(command, actor, { manager });
      await sharing.apply(command, actor, { manager, fingerprint });
    });
    const gate = first === 'copy'
      ? race.gate(copy, { label: 'cloned', when: 'after', match: sql.insertInto('interface_shared_configs') })
      : race.gate(edit, { label: 'changed', when: 'after', match: (text) => /UPDATE interface_shared_legs SET/.test(text) });
    const a = first === 'copy' ? startCopy() : startEdit();
    assert.equal(await progress(a, { gate }), 'gated');
    const b = first === 'copy' ? startEdit() : startCopy();
    assert.equal(await progress(b, { party: first === 'copy' ? edit : copy }), 'blocked');
    gate.release();
    const [settledA, settledB] = await Promise.allSettled([a, b]);
    const [copied, edited] = first === 'copy' ? [settledA, settledB] : [settledB, settledA];
    assert.equal(edited.status, 'fulfilled');
    const rows = () => race.read(
      `SELECT d.id = $2 AS original, d.job_name, count(*)::int AS uses FROM interface_shared_legs d
       JOIN interface_bindings b ON b.tenant_id = d.tenant_id AND b.shared_leg_id = d.id
       WHERE d.tenant_id = $1 GROUP BY 1, 2 ORDER BY 1 DESC`, [tenantId, shared_leg_id]);
    if (first === 'edit') {
      // The wizard's selection was read before the edit committed: the version asks for a new review.
      assert.equal(copied.status, 'rejected');
      assert.equal((copied as PromiseRejectedResult).reason?.getResponse?.().code, 'INTERFACE_CHANGE_PREVIEW_CHANGED');
      assert.deepEqual(await rows(), [{ original: true, job_name: 'Nightly', uses: 1 }]);
      return;
    }
    assert.equal(copied.status, 'fulfilled');
    assert.deepEqual(await rows(), [
      { original: true, job_name: 'Nightly', uses: 1 },
      { original: false, job_name: null, uses: 1 },
    ], 'the copy owns its definition: a later edit only changes the original');
  });
}

void runRaceSpecs('version of a shared interface', [
  ['a version reviewed before a committed edit asks for a new review', () => sharedEdit('edit')],
  ['a later edit only changes the original', () => sharedEdit('copy')],
]);
