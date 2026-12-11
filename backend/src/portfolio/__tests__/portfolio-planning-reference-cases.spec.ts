import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { backendPath } from '../../common/__tests__/backend-root';
import { PlanningItem, planPortfolio } from '../services/portfolio-planning-calculation';

// The reference cases of the roadmap calculation replay with every output
// compared: start, end, reason, deadline gap, served first, the parts of an
// independent project and who holds its date. The small cases were worked out
// by hand; the portfolio cases are the reference engine's output.

type RefProject = {
  id: string;
  it: Record<string, number>;
  biz?: Record<string, number>;
  mode?: 'solo' | 'ensemble';
  after?: string[];
  notBefore?: string;
  deadline?: string;
};
type RefCase = {
  nom: string;
  relu_a_la_main: boolean;
  entrees: { k?: number; people: Record<string, number>; projects: RefProject[]; pause?: boolean; perim?: 'it' | 'full'; today?: string };
  sorties: Record<string, Record<string, unknown>>;
};

const REASONS: Record<string, string> = { no_availability: 'sans-disponibilite', blocked: 'bloqueur', loop: 'boucle' };

const fixture = JSON.parse(
  readFileSync(backendPath('src', 'portfolio', '__tests__', 'fixtures', 'planning-calculation-cases.json'), 'utf8'),
) as { cas: RefCase[] };

assert.equal(fixture.cas.length, 70, 'seventy reference cases');
assert.equal(fixture.cas.filter((c) => c.relu_a_la_main).length, 42, 'the 42 small cases are worked out by hand');

for (const c of fixture.cas) {
  const en = c.entrees;
  const items: PlanningItem[] = en.projects.map((p) => ({
    id: p.id,
    it: p.it,
    biz: p.biz,
    mode: p.mode === 'solo' ? 'independent' : 'collaborative',
    after: p.after,
    notBefore: p.notBefore,
    deadline: p.deadline,
  }));
  const r = planPortfolio(items, en.k || 2, en.perim === 'full', en.people, en.today || '2026-12-07', {
    allowPause: en.pause !== false,
  });
  for (const p of en.projects) {
    const got = r.projects[p.id];
    const o: Record<string, unknown> = { debut: got.startWeek, fin: got.endWeek };
    if (got.reason) o.raison = REASONS[got.reason.code];
    if (p.deadline && got.deadlineGapWeeks != null) o.ecart_echeance = got.deadlineGapWeeks;
    if (got.servedFirst) o.servi_en_premier = true;
    if (p.mode === 'solo') {
      const parts: Record<string, [number, number | null]> = {};
      for (const part of got.parts) {
        if (part.startWeek != null) parts[part.persons[0]] = [part.startWeek, part.endWeek];
      }
      o.parts = parts;
      if (got.endWeek != null) o.tenu_par = got.heldBy;
    }
    assert.deepEqual(o, c.sorties[p.id], `${c.nom}: ${p.id}`);
  }
}

console.log('portfolio-planning-reference-cases.spec: ok');
