import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { textOrNull } from '../../../common/text-or-null';
import { KnowledgeService } from '../../../knowledge/knowledge.service';
import { AiMutationPreview } from '../../ai-mutation-preview.entity';
import { AiWriteLanguage, previewSummaryText, writeActionText } from '../../ai-write-texts';
import { AiExecutionContextWithManager } from '../../ai.types';
import { AiDocumentMutationSupportService } from '../ai-document-mutation-support.service';
import { buildAiMutationAudit } from '../ai-mutation-audit.util';
import {
  AiMutationOperation,
  AiMutationPreviewPresentation,
  AiPreparedMutationPreview,
} from '../ai-mutation-operation.types';
import { previewTarget } from '../ai-preview-target';

const PublishDocumentInputSchema = z.object({
  document_id: z.string().trim().min(1)
    .describe('The document UUID, DOC reference, or document title. Prefer a DOC reference when available.'),
});

type PublishDocumentInput = z.infer<typeof PublishDocumentInputSchema>;

/** The text fields a publication changes, with the name the card gives them. */
const TEXT_FIELDS = [
  { key: 'title', name: 'title', label: 'Title', format: 'text' },
  { key: 'summary', name: 'summary', label: 'Summary', format: 'text' },
  { key: 'content', name: 'content_markdown', label: 'Content', format: 'markdown' },
] as const;

/** "Publish" of the document page: the draft becomes the text everyone reads (`KnowledgeService.publish`). */
@Injectable()
export class PublishDocumentAiMutationOperation implements AiMutationOperation<PublishDocumentInput> {
  readonly toolName = 'publish_document' as const;
  readonly description = 'Create a preview to publish one knowledge document: its unpublished draft, or a document never published, becomes the text everyone reads, as a new version. Requires explicit user approval before execution.';
  readonly inputSchema = PublishDocumentInputSchema;
  readonly inputSummary = {
    document_id: 'The document UUID, DOC reference, or document title. Prefer a DOC reference when available.',
  };
  readonly businessResource = 'knowledge';
  readonly writePreview = {
    entity_type: 'documents',
    fields: ['status'],
    reversible: false,
    prompt_hint: 'Editing a published document changes its draft only. Use `publish_document` when the person asks to publish the document, never on your own after an edit.',
  };

  constructor(
    private readonly support: AiDocumentMutationSupportService,
    private readonly knowledge: KnowledgeService,
  ) {}

  async prepareCreatePreview(
    context: AiExecutionContextWithManager,
    input: PublishDocumentInput,
  ): Promise<AiPreparedMutationPreview> {
    const document = await this.support.resolveDocumentSnapshot(context, input.document_id);
    await this.support.assertUpdatePreviewAllowed(context, document.document_id);
    if (document.is_managed_integrated_document) {
      throw new BadRequestException('Managed integrated documents have no draft to publish');
    }

    const published = { title: document.target_title, summary: document.summary, content_markdown: document.content_markdown };
    const next = document.draft ?? published;
    const changed = TEXT_FIELDS.filter(({ name }) => (next[name] ?? '') !== (published[name] ?? ''));
    if (document.status === 'published' && changed.length === 0) {
      throw new BadRequestException('This document has nothing to publish.');
    }

    return {
      targetEntityType: 'documents',
      targetEntityId: document.document_id,
      mutationInput: {
        status: 'published',
        ...Object.fromEntries(changed.map(({ name }) => [name, next[name]])),
      },
      currentValues: {
        target_ref: document.target_ref,
        target_title: document.target_title,
        status: document.status,
        revision: document.revision,
        draft_revision: document.draft?.revision ?? null,
        ...Object.fromEntries(changed.map(({ name }) => [name, published[name]])),
      },
    };
  }

  presentPreview(preview: AiMutationPreview, language: AiWriteLanguage = 'en'): AiMutationPreviewPresentation {
    const current = preview.current_values ?? {};
    const mutation = preview.mutation_input ?? {};
    const ref = textOrNull(current.target_ref) ?? 'document';

    const changes: AiMutationPreviewPresentation['changes'] = {};
    if (current.status !== mutation.status) {
      changes.status = { label: 'Status', from: textOrNull(current.status), to: textOrNull(mutation.status), format: 'text' };
    }
    for (const { key, name, label, format } of TEXT_FIELDS) {
      if (!Object.prototype.hasOwnProperty.call(mutation, name)) continue;
      changes[key] = { label, from: textOrNull(current[name]), to: textOrNull(mutation[name]), format };
    }

    let summary = `Preview ${preview.id} ${preview.status}.`;
    switch (preview.status) {
      case 'pending':
        summary = `Publish ${ref}.`;
        break;
      case 'executed':
        summary = `${ref} published.`;
        break;
      case 'rejected':
        summary = `Publication of ${ref} was rejected.`;
        break;
      case 'expired':
        summary = `Publication preview for ${ref} expired before approval.`;
        break;
      case 'failed':
        summary = preview.error_message || `Publication of ${ref} failed.`;
        break;
    }
    if (language !== 'en') {
      summary = previewSummaryText(language, preview.status, writeActionText.publishDocument(language, ref), {
        errorMessage: preview.error_message,
      });
    }

    return { target: previewTarget(preview, 'documents'), changes, summary };
  }

  async executePreview(context: AiExecutionContextWithManager, preview: AiMutationPreview): Promise<void> {
    const current = preview.current_values ?? {};
    const documentId = preview.target_entity_id;
    if (!documentId) {
      throw new BadRequestException('Preview is missing the target document.');
    }

    const live = await this.support.resolveDocumentSnapshot(context, documentId);
    this.support.assertRevisionsUnchanged(live, current);
    await this.knowledge.publish(
      documentId,
      { revision: Number(current.revision), draft_revision: current.draft_revision ?? null },
      context.userId,
      { manager: context.manager, audit: buildAiMutationAudit(preview) },
    );
  }
}
