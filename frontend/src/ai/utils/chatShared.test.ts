import { describe, expect, it } from 'vitest';
import { AiMutationPreview } from '../aiTypes';
import { extractMutationPreviews, formatAttachmentSize, isMutationPreview } from './chatShared';

function preview(previewId: string): AiMutationPreview {
  return {
    preview_id: previewId,
    tool_name: 'create_task',
    status: 'pending',
    target: { entity_type: 'task', entity_id: null, ref: null, title: null },
    changes: {},
    requires_confirmation: true,
    actions: ['approve', 'reject'],
  } as AiMutationPreview;
}

describe('isMutationPreview', () => {
  it('rejects an object without a preview id', () => {
    expect(isMutationPreview({ status: 'pending', tool_name: 'create_task', target: {}, changes: {} })).toBe(false);
  });

  it('accepts a preview', () => {
    expect(isMutationPreview(preview('pv-1'))).toBe(true);
  });
});

describe('extractMutationPreviews', () => {
  it('returns the list a result carries, without the entries that are not previews', () => {
    expect(extractMutationPreviews({ previews: [preview('pv-1'), { status: 'pending' }, preview('pv-2')] }))
      .toEqual([preview('pv-1'), preview('pv-2')]);
  });
});

describe('formatAttachmentSize', () => {
  it('renders nothing for a zero size', () => {
    expect(formatAttachmentSize(0)).toBe('');
  });

  it('renders kilobytes and megabytes', () => {
    expect(formatAttachmentSize(1536)).toBe('2 KB');
    expect(formatAttachmentSize(1.5 * 1024 * 1024)).toBe('1.5 MB');
  });
});