import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { backendPath } from '../../common/__tests__/backend-root';
import { PlanningItem, PlanningProjectResult, planPortfolio, weekIndex } from '../services/portfolio-planning-calculation';
import { PlanningInput, PlanningSide } from '../services/portfolio-planning-prepare';
import { computeRoadmap } from '../services/portfolio-planning-roadmap';

// The reference cases of the roadmap calculation replay with every output
// compared: start, end, reason, deadline gap, served first, the parts of an
// independent project and who holds its date. The small cases were worked out
// by hand; the portfolio cases are the reference engine's output. The opening
// cases go through the product's path: the reference writes a start in force
// as a "not before", here it is the planned start of a project not started.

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

const sum = (m?: Record<string, number>) => Object.values(m ?? {}).reduce((a, b) => a + b, 0);

/** The days per person as shares entered by hand, on a side without a lead. */
function side(m?: Record<string, number>): PlanningSide {
  const ids = Object.keys(m ?? {});
  return { leadId: null, memberIds: ids, shares: ids.map((personId) => ({ personId, pct: ((m as Record<string, number>)[personId] / sum(m)) * 100 })) };
}

/** An opening case through the product: computeRoadmap(..., 'open'), its dates back into weeks. */
function openThroughTheProduct(en: RefCase['entrees']): Record<string, PlanningProjectResult | undefined> {
  const today = en.today || '2026-12-07';
  const input: PlanningInput = {
    today,
    people: Object.entries(en.people).map(([id, perWeek]) => ({ id, firstName: id, lastName: '', availabilityDaysPerMonth: (perWeek * 52) / 12 })),
    projects: en.projects.map((p, i) => ({
      id: p.id,
      itemNumber: i + 1,
      status: 'planned',
      effortIt: sum(p.it),
      effortBusiness: sum(p.biz),
      progress: 0,
      score: null,
      plannedStart: p.notBefore ?? null,
      plannedEnd: null,
      actualStart: null,
      mode: p.mode === 'solo' ? 'independent' : 'collaborative',
      it: side(p.it),
      business: side(p.biz),
      blockers: p.after ?? [],
      notBefore: null,
      deadline: p.deadline ?? null,
    })),
    settings: { maxParallel: en.k || 2, allowPause: en.pause !== false, countBusinessEffort: en.perim === 'full' },
    keptRank: en.projects.map((p) => p.id),
  };
  const r = computeRoadmap(input, 'open');
  const week = (ymd: string | null) => (ymd == null ? null : weekIndex(ymd, today));
  const out: Record<string, PlanningProjectResult | undefined> = {};
  for (const p of r.projects) {
    out[p.projectId] = {
      startWeek: week(p.start),
      endWeek: week(p.end),
      partialEndWeek: week(p.partialEnd),
      reason: p.reason,
      firstWorkWeek: week(p.firstWork),
      parts: p.parts.map((x) => ({ ...x, startWeek: week(x.start), firstWorkWeek: week(x.firstWork), endWeek: week(x.end) })),
      heldBy: p.heldBy,
      servedFirst: p.servedFirst,
      deadlineWeek: null,
      deadlineGapWeeks: p.deadlineGapWeeks,
      missing: p.deadlineMissing,
      lateBecause: p.deadlineLateBecause,
    };
  }
  return out;
}

let throughTheProduct = 0;
for (const c of fixture.cas) {
  const en = c.entrees;
  let projects: Record<string, PlanningProjectResult | undefined>;
  if (c.nom.startsWith('Portefeuille réel, ouverture')) {
    projects = openThroughTheProduct(en);
    throughTheProduct++;
  } else {
    const items: PlanningItem[] = en.projects.map((p) => ({
      id: p.id,
      it: p.it,
      biz: p.biz,
      mode: p.mode === 'solo' ? 'independent' : 'collaborative',
      after: p.after,
      notBefore: p.notBefore,
      deadline: p.deadline,
    }));
    projects = planPortfolio(items, en.k || 2, en.perim === 'full', en.people, en.today || '2026-12-07', {
      allowPause: en.pause !== false,
    }).projects;
  }
  for (const p of en.projects) {
    const got = projects[p.id];
    // A project without work in scope is not computed: no start, no end.
    if (!got) {
      assert.deepEqual({ debut: null, fin: null }, c.sorties[p.id], `${c.nom}: ${p.id}`);
      continue;
    }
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
assert.equal(throughTheProduct, 12, 'the twelve opening cases go through the product');

console.log('portfolio-planning-reference-cases.spec: ok');
