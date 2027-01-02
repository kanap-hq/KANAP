/**
 * What a draft's fields became after the draft was sent (`useDraftCreation`): the person goes on
 * typing while the record is written, and the write carried only what was there when it started.
 */

/** The fields of `now` that differ from `sent`, or null when none does. */
export function changedFields<T extends object, K extends keyof T>(
  sent: T,
  now: T,
  fields: readonly K[],
): { [P in K]?: T[P] } | null {
  const changed: { [P in K]?: T[P] } = {};
  let any = false;
  for (const field of fields) {
    if (Object.is(sent[field], now[field])) continue;
    changed[field] = now[field];
    any = true;
  }
  return any ? changed : null;
}

/** Several refusals said in one notice: each message once, one after the other. */
export function joinRefusals(shown: string | null, message: string): string {
  return !shown || shown.includes(message) ? shown || message : `${shown} ${message}`;
}

/** The refusals left once `patch` gives some fields a new value: a refusal stays until its field changes. */
export function dropRefusals<T extends Partial<Record<string, string>>>(refusals: T, patch: object): T {
  return Object.keys(patch).some((field) => field in refusals)
    ? Object.fromEntries(Object.entries(refusals).filter(([field]) => !(field in patch))) as T
    : refusals;
}

/**
 * Saves, on the record the draft has just created, what changed in the draft since it was sent,
 * and looks again until nothing is left: a field edited while a save is under way is saved as
 * well. The last look and the page's move to the record follow each other with no event between,
 * so no edit falls in the gap. `save` rejects when the record refuses the edits. With `refuse`, each
 * field is then saved alone, so that only what is refused is not saved, and `refuse` shows why under
 * its field, as for a change of the record: the text stays there once the record opens
 * (`useFieldDraft`, `refused`). Without it the refusal goes to the caller.
 */
export async function saveEditsSince<T extends object, K extends keyof T>({ sent, now, fields, save, refuse }: {
  sent: T;
  now: () => T;
  fields: readonly K[];
  save: (edits: { [P in K]?: T[P] }) => Promise<void>;
  refuse?: (error: unknown, field: K) => void;
}): Promise<void> {
  const saveOrRefuse = async (edits: { [P in K]?: T[P] }): Promise<void> => {
    try {
      await save(edits);
    } catch (e) {
      if (!refuse) throw e;
      const given = fields.filter((field) => field in edits);
      if (given.length > 1) {
        for (const field of given) await saveOrRefuse({ [field]: edits[field] } as { [P in K]?: T[P] });
      } else if (Object.is(now()[given[0]], edits[given[0]])) {
        // A field given again meanwhile is saved on the next look.
        refuse(e, given[0]);
      }
    }
  };
  let known = sent;
  for (;;) {
    const current = now();
    const edits = changedFields(known, current, fields);
    if (!edits) return;
    known = current;
    await saveOrRefuse(edits);
  }
}
