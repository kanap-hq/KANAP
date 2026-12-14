import * as assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { roadmapOccupationExport } from '../services/roadmap-occupation-export';

const person = (id: string, teamId: string | null, daysPerWeek: number) => ({
  who: { personId: id, teamId, persons: 1 }, daysPerWeek,
});
const capacity = [person('Ada', 'ops', 2), person('Ben', 'ops', 3), person('Cal', 'ops', 0), person('Dan', null, 2)];
const load = (i: number, days: number, projectKey: string) => ({ who: capacity[i].who, days, projectKey });
const roadmap = {
  launch: 'propose', readsPersons: true, capacity,
  persons: capacity.map(({ who }) => ({ id: who.personId, firstName: who.personId, lastName: null, ref: null, teamId: who.teamId })),
  teams: [{ id: 'ops', name: 'Ops' }],
  weeks: [
    { monday: '2026-12-28', idle: [], load: [load(0, 1, 'a'), load(0, 0.5, 'b')] },
    { monday: '2027-01-04', idle: [], load: [load(1, 3, 'a')] },
  ],
  settings: { maxParallel: 2, allowPause: true, countBusinessEffort: false },
} satisfies Parameters<typeof roadmapOccupationExport>[0];
const pct = (value: number) => ({ kind: 'percent', value });
const result = roadmapOccupationExport(roadmap, 'fr');
const [contributors, teams] = result.tables;
assert.deepEqual(contributors.columns.slice(3, 5).map(c => c.header), ['2026-12-28', '2027-01-04']);
assert.equal(contributors.rows.length, 3, 'no empty unassigned group');
assert.deepEqual(contributors.rows[0].slice(3), [pct(0.75), pct(0), pct(0.375)]);
assert.deepEqual(contributors.rows[2].slice(3), [null, null, null], 'no capacity');
assert.deepEqual(teams.rows[0].slice(2), [pct(0.3), pct(0.6), pct(0.45)], 'team capacity includes idle people');
assert.deepEqual(result.parameters[0], ['Simulation', 'Oui']);
const unassigned = { ...roadmap, weeks: [{ monday: '2026-12-28', idle: [], load: [load(3, 1, 'c')] }] };
assert.equal(roadmapOccupationExport(unassigned, 'en').tables[1].rows[1][0], 'No team');
assert.throws(() => roadmapOccupationExport({ ...roadmap, readsPersons: false }, 'fr'), ForbiddenException);
console.log('roadmap-occupation-export.spec: ok');
