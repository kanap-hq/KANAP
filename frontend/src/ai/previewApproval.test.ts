import { describe, expect, it } from 'vitest';
import type { AiMutationPreview } from './aiTypes';
import { isApprovable, isRejectable } from './previewApproval';

function card(validation: Record<string, unknown> | undefined, status = 'pending'): AiMutationPreview {
  return { status, requires_confirmation: true, actions: ['approve', 'reject'], import_mapping: validation ? { validation } : undefined } as unknown as AiMutationPreview;
}

describe('isApprovable', () => {
  it('excludes read-only cards from both batch actions', () => {
    const hidden = { ...card(undefined), actions: [], requires_confirmation: false };
    expect(isApprovable(hidden)).toBe(false);
    expect(isRejectable(hidden)).toBe(false);
    expect(isApprovable({ ...card(undefined), actions: ['reject'] })).toBe(false);
    expect(isRejectable({ ...card(undefined), actions: ['approve'] })).toBe(false);
    expect(isApprovable({ ...card(undefined), requires_confirmation: false })).toBe(false);
  });

  it('takes a pending card whose check passed with something to import', () => {
    expect(isApprovable(card({ ok: true, inserted: 2, updated: 0 }))).toBe(true);
    expect(isApprovable(card(undefined))).toBe(true);
  });

  it('leaves out a card whose check refused the file, or with nothing to import', () => {
    expect(isApprovable(card({ ok: false }))).toBe(false);
    expect(isApprovable(card({ ok: true, nothing_to_import: true, inserted: 0, updated: 0 }))).toBe(false);
  });

  it('leaves out a change in bulk whose records are all left out, "Approve all" included', () => {
    const bulk = (kept: number) => ({ ...card(undefined), bulk_edit: { kept, excluded: 2 - kept, rows: [] } }) as unknown as AiMutationPreview;
    expect(isApprovable(bulk(0))).toBe(false);
    expect(isApprovable(bulk(1))).toBe(true);
  });

  it('leaves out a card that is no longer pending', () => {
    expect(isApprovable(card({ ok: true }, 'executed'))).toBe(false);
  });
});
