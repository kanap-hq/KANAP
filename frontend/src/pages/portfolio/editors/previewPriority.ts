interface CriterionValue {
  id: string;
  label: string;
  position: number;
  triggers_mandatory_bypass: boolean;
}

export interface ScoringCriterion {
  id: string;
  name: string;
  enabled: boolean;
  inverted: boolean;
  weight: number;
  values: CriterionValue[];
}

/** Preview the same weighted score as the portfolio criteria service for the enabled criteria. */
export function previewPriority(criteria: ScoringCriterion[], answers: Record<string, string>, mandatoryEnabled: boolean) {
  let weightedTotal = 0;
  let totalWeight = 0;
  let answered = false;

  for (const criterion of criteria) {
    const id = answers[criterion.id];
    const choice = criterion.values.find((value) => value.id === id);
    if (choice) {
      if (mandatoryEnabled && choice.triggers_mandatory_bypass) return { score: 100, mandatory: true };
      answered = true;
    }
    // A removed answer is excluded. A blank answer counts at position zero.
    if ((id && !choice) || criterion.values.length < 2) continue;
    const last = criterion.values.length - 1;
    const position = choice?.position ?? 0;
    const percentage = ((criterion.inverted ? last - position : position) / last) * 100;
    const weight = Number(criterion.weight) || 1;
    weightedTotal += percentage * weight;
    totalWeight += weight;
  }
  const score = answered && totalWeight > 0 ? Math.round((weightedTotal / totalWeight) * 100) / 100 : null;
  return { score, mandatory: false };
}
