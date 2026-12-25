import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { codedForbidden } from '../auth/module-right-required';
import { EntityManager } from 'typeorm';
import { normalizeMarkdownRichText } from '../common/markdown-worker';
import {
  buildKnowledgeWorkflowApprovedEmail,
  buildKnowledgeWorkflowCancelledEmail,
  buildKnowledgeWorkflowChangesRequestedEmail,
  buildKnowledgeWorkflowRequestedEmail,
  buildKnowledgeWorkflowReviewedEmail,
} from '../notifications/notification-templates';
import { DocumentContributor } from './document-contributor.entity';
import { DocumentEditLock } from './document-edit-lock.entity';
import { DocumentWorkflowParticipant } from './document-workflow-participant.entity';
import { DocumentWorkflow } from './document-workflow.entity';
import { Document } from './document.entity';
import { KnowledgeService } from './knowledge.service';
import { documentRevisionConflict } from './document-revision-conflict';

type DocumentWorkflowStage = 'reviewer' | 'approver';
type DocumentWorkflowStatus = 'pending_review' | 'pending_approval' | 'changes_requested' | 'approved' | 'reviewed' | 'cancelled';

type WorkflowMutationOptions = {
  manager?: EntityManager;
};

function dedupeStrings(values: unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const normalized = String(value || '').trim();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

@Injectable()
export class KnowledgeWorkflowService {
  constructor(private readonly knowledge: KnowledgeService) {}

  private getManager(opts?: WorkflowMutationOptions): EntityManager {
    return this.knowledge.getManager(opts);
  }

  private async getPendingWorkflowParticipantOrThrow(
    workflowId: string,
    userId: string,
    stage: DocumentWorkflowStage,
    manager: EntityManager,
  ): Promise<DocumentWorkflowParticipant> {
    const participant = await manager.getRepository(DocumentWorkflowParticipant).findOne({
      where: {
        workflow_id: workflowId,
        user_id: userId,
        stage,
      } as any,
    });
    if (!participant) {
      throw codedForbidden('WORKFLOW_STAGE_NOT_ASSIGNED', 'You are not assigned to the active workflow stage');
    }
    if (participant.decision !== 'pending') {
      throw new BadRequestException('You have already acted on this workflow stage');
    }
    return participant;
  }

  private async assertWorkflowCancellationAllowed(
    documentId: string,
    workflowId: string,
    currentStage: DocumentWorkflowStage | null,
    userId: string,
    manager: EntityManager,
  ): Promise<void> {
    const knowledgeLevel = await this.knowledge.getKnowledgeLevelForUser(manager, userId);
    if (this.knowledge.hasPermissionLevel(knowledgeLevel || undefined, 'admin')) {
      return;
    }

    // One after the other: the request's single connection runs its queries in turn anyway.
    const ownerRows = await manager.query<Array<{ present: number }>>(
      `SELECT 1 AS present
       FROM document_contributors
       WHERE document_id = $1
         AND user_id = $2
         AND role = 'owner'
       LIMIT 1`,
      [documentId, userId],
    );
    const requesterRows = await manager.query<Array<{ present: number }>>(
      `SELECT 1 AS present
       FROM document_workflows
       WHERE id = $1
         AND requested_by = $2
       LIMIT 1`,
      [workflowId, userId],
    );
    const participantRows = currentStage
      ? await manager.query<Array<{ present: number }>>(
          `SELECT 1 AS present
           FROM document_workflow_participants
           WHERE workflow_id = $1
             AND user_id = $2
             AND stage = $3
             AND decision = 'pending'
           LIMIT 1`,
          [workflowId, userId, currentStage],
        )
      : [] as Array<{ present: number }>;

    if (ownerRows.length > 0 || requesterRows.length > 0 || participantRows.length > 0) {
      return;
    }

    throw codedForbidden('WORKFLOW_CANCEL_NOT_ALLOWED', 'You are not allowed to cancel this review workflow');
  }

  private async finalizeWorkflowApproved(
    document: Document,
    workflow: DocumentWorkflow,
    actedByUserId: string,
    appBaseUrl: string | null | undefined,
    manager: EntityManager,
  ): Promise<void> {
    const draft = await this.knowledge.getDraft(document.id, manager);
    const published = await this.knowledge.publishDocument(document, draft, actedByUserId, manager, { approval: true });
    if (!published) {
      // A published document approved as it stands: its review date moves, its text does not.
      document.last_reviewed_at = new Date();
      document.updated_by = actedByUserId;
      await manager.getRepository(Document).save(document);
      await this.knowledge.createSystemActivity(document.id, actedByUserId, 'decision', 'Workflow approved', manager);
    }

    workflow.status = 'approved';
    workflow.completed_at = new Date();
    // The revision the approval validates (`is_validated_current_revision`): the one just published.
    workflow.requested_revision = Number(document.revision);
    await manager.getRepository(DocumentWorkflow).save(workflow);

    const documentUrl = this.knowledge.buildKnowledgeDocumentUrl(appBaseUrl, document.item_number);
    const recipients = await this.knowledge.getDocumentNotificationRecipients(
      manager,
      document.id,
      [workflow.requested_by, actedByUserId],
    );
    await this.knowledge.sendWorkflowEmail(recipients, (locale, branding) => buildKnowledgeWorkflowApprovedEmail({
      documentRef: `DOC-${document.item_number}`,
      documentTitle: document.title,
      documentUrl,
      branding,      locale,
    }), document.tenant_id);
  }

  /**
   * The end of a review nobody approves: an opinion, which publishes nothing. A document never
   * published goes back to `draft`; the person who asked is told.
   */
  private async finalizeWorkflowReviewed(
    document: Document,
    workflow: DocumentWorkflow,
    actedByUserId: string,
    appBaseUrl: string | null | undefined,
    manager: EntityManager,
  ): Promise<void> {
    workflow.status = 'reviewed';
    workflow.completed_at = new Date();
    await manager.getRepository(DocumentWorkflow).save(workflow);
    await this.closeReviewWithoutPublishing(document, actedByUserId, 'decision', 'Review completed', manager);

    const recipients = await this.knowledge.getWorkflowRequesterEmail(manager, workflow.requested_by);
    await this.knowledge.sendWorkflowEmail(recipients, (locale, branding) => buildKnowledgeWorkflowReviewedEmail({
      documentRef: `DOC-${document.item_number}`,
      documentTitle: document.title,
      documentUrl: this.knowledge.buildKnowledgeDocumentUrl(appBaseUrl, document.item_number),
      branding,
      locale,
    }), document.tenant_id);
  }

  /**
   * Leaves a review that publishes nothing. The status of a published document never moved, and its
   * draft stays; any other document goes back from `in_review` to `draft`.
   */
  private async closeReviewWithoutPublishing(
    document: Document,
    userId: string,
    type: 'change' | 'decision',
    activity: string,
    manager: EntityManager,
  ): Promise<void> {
    await manager.getRepository(DocumentEditLock).delete({ document_id: document.id, tenant_id: document.tenant_id });
    if (document.status === 'published') {
      await this.knowledge.createDraftReviewActivity(document.id, userId, type, activity, manager);
      return;
    }
    document.status = 'draft';
    document.updated_by = userId;
    await manager.getRepository(Document).save(document);
    await this.knowledge.createSystemActivity(document.id, userId, type, activity, manager, { status: ['in_review', 'draft'] });
  }

  /**
   * A decision is about the text that was read: a revision the body gives and that moved is a
   * conflict. `draft_revision: null` says that no draft was read. Asked after the person is known as
   * a participant, since the answer tells whether there is a draft.
   */
  private async assertDecisionOnTextRead(document: Document, body: any, manager: EntityManager): Promise<void> {
    if (body?.revision != null && Number(body.revision) !== Number(document.revision)) throw documentRevisionConflict();
    if (body?.draft_revision !== undefined) {
      this.knowledge.assertDraftRevision(await this.knowledge.getDraft(document.id, manager), body.draft_revision);
    }
  }

  /** An activity in the course of a review: kept from the readers of a published document. */
  private async recordReviewStep(
    document: Document,
    userId: string,
    type: 'change' | 'decision',
    content: string,
    manager: EntityManager,
  ): Promise<void> {
    if (document.status === 'published') {
      await this.knowledge.createDraftReviewActivity(document.id, userId, type, content, manager);
    } else {
      await this.knowledge.createSystemActivity(document.id, userId, type, content, manager);
    }
  }

  /**
   * Who is asked: the people the body names (`reviewer_ids`, `approver_ids`), each added to the
   * document's contributors under that role when they are not yet; without either list, every
   * reviewer and approver of the document.
   */
  private async resolveParticipants(
    document: Document,
    body: any,
    manager: EntityManager,
  ): Promise<{ reviewerIds: string[]; approverIds: string[]; added: boolean }> {
    const repo = manager.getRepository(DocumentContributor);
    const contributors = await repo.find({
      where: { document_id: document.id, tenant_id: document.tenant_id },
      order: { created_at: 'ASC' },
    });
    const idsOf = (role: string) => dedupeStrings(contributors.filter((row) => row.role === role).map((row) => row.user_id));
    if (body?.reviewer_ids == null && body?.approver_ids == null) {
      return { reviewerIds: idsOf('reviewer'), approverIds: idsOf('validator'), added: false };
    }

    const listOf = (value: unknown, field: string): string[] => {
      if (value == null) return [];
      if (!Array.isArray(value)) throw new BadRequestException(`${field} must be a list of user ids`);
      return dedupeStrings(value).map((id) => id.toLowerCase());
    };
    const reviewerIds = listOf(body.reviewer_ids, 'reviewer_ids');
    const approverIds = listOf(body.approver_ids, 'approver_ids');
    const wanted = dedupeStrings([...reviewerIds, ...approverIds]);
    // The people the document's contributor list offers (`listContributorOptions`).
    const known = new Set((await this.knowledge.listContributorOptions({ manager })).map((user) => user.id));
    if (wanted.some((id) => !known.has(id))) {
      throw new BadRequestException('One or more reviewers or approvers were not found');
    }
    let added = false;
    for (const [role, ids] of [['reviewer', reviewerIds], ['validator', approverIds]] as const) {
      const present = new Set(idsOf(role));
      for (const user_id of ids) {
        if (present.has(user_id)) continue;
        await repo.insert({ tenant_id: document.tenant_id, document_id: document.id, user_id, role, is_primary: false });
        added = true;
      }
    }
    return { reviewerIds, approverIds, added };
  }

  async requestWorkflowReview(
    idOrRef: string,
    body: any,
    userId: string,
    appBaseUrl: string | null | undefined,
    opts?: WorkflowMutationOptions,
  ) {
    const manager = this.getManager(opts);
    const documentId = await this.knowledge.resolveDocumentId(idOrRef, manager);
    await this.knowledge.lockDocumentRow(documentId, manager);
    await this.knowledge.assertDocumentWritable(documentId, manager, userId);
    const document = await manager.getRepository(Document).findOne({ where: { id: documentId } as any });
    if (!document) throw new NotFoundException('Document not found');
    await this.knowledge.assertIntegratedDocumentWorkflowRequestAllowed(documentId, manager);

    const incomingRevision = Number(body?.revision);
    if (!Number.isFinite(incomingRevision)) {
      throw new BadRequestException('revision is required');
    }
    if (incomingRevision !== Number(document.revision)) {
      throw documentRevisionConflict();
    }
    const draft = await this.knowledge.getDraft(documentId, manager);
    this.knowledge.assertDraftRevision(draft, body?.draft_revision);

    const activeWorkflow = await this.knowledge.getActiveWorkflow(documentId, manager);
    if (activeWorkflow) {
      throw new BadRequestException('A review workflow is already active for this document');
    }

    if (document.status === 'archived' || document.status === 'obsolete') {
      throw new BadRequestException('Archived or obsolete documents cannot be sent to review');
    }

    await this.knowledge.assertDocumentUnlockedForUser(documentId, userId, manager);

    const { reviewerIds, approverIds, added } = await this.resolveParticipants(document, body, manager);
    if (!reviewerIds.length && !approverIds.length) {
      throw new BadRequestException('Assign at least one reviewer or approver before requesting review');
    }

    await this.knowledge.keepAutomaticVersion(document, draft, 'Review requested', manager);

    const workflowStatus: DocumentWorkflowStatus = reviewerIds.length ? 'pending_review' : 'pending_approval';
    const workflow = manager.getRepository(DocumentWorkflow).create({
      document_id: documentId,
      status: workflowStatus,
      requested_revision: Number(document.revision || 0),
      requested_by: userId,
      completed_at: null,
    });
    const savedWorkflow = await manager.getRepository(DocumentWorkflow).save(workflow);

    for (const reviewerId of reviewerIds) {
      await manager.getRepository(DocumentWorkflowParticipant).save(
        manager.getRepository(DocumentWorkflowParticipant).create({
          workflow_id: savedWorkflow.id,
          user_id: reviewerId,
          stage: 'reviewer',
          decision: 'pending',
        }),
      );
    }
    for (const approverId of approverIds) {
      await manager.getRepository(DocumentWorkflowParticipant).save(
        manager.getRepository(DocumentWorkflowParticipant).create({
          workflow_id: savedWorkflow.id,
          user_id: approverId,
          stage: 'approver',
          decision: 'pending',
        }),
      );
    }

    await manager.getRepository(DocumentEditLock).delete({ document_id: documentId, tenant_id: document.tenant_id });
    const activity = workflowStatus === 'pending_review' ? 'Review requested' : 'Approval requested';
    if (document.status === 'published') {
      // Its readers, and the agents, keep the published text while its draft is reviewed.
      await this.knowledge.createDraftReviewActivity(documentId, userId, 'change', activity, manager);
    } else {
      const previousStatus = document.status;
      document.status = 'in_review';
      document.updated_by = userId;
      await manager.getRepository(Document).save(document);
      await this.knowledge.createSystemActivity(documentId, userId, 'change', activity, manager, { status: [previousStatus, 'in_review'] });
    }
    // After the save above, which would write back the date the document was read with: this row dates it.
    if (added) await this.knowledge.auditContributorsAdded(document, userId, manager);

    const documentUrl = this.knowledge.buildKnowledgeDocumentUrl(appBaseUrl, document.item_number);
    const requesterName = await this.knowledge.getUserDisplayName(userId, manager);
    const stage = workflowStatus === 'pending_review' ? 'reviewer' : 'approver';
    const recipients = await this.knowledge.getWorkflowParticipantEmails(manager, savedWorkflow.id, stage);
    await this.knowledge.sendWorkflowEmail(recipients, (locale, branding) => buildKnowledgeWorkflowRequestedEmail({
      documentRef: `DOC-${document.item_number}`,
      documentTitle: document.title,
      documentUrl,
      requesterName,
      stage: stage === 'reviewer' ? 'review' : 'approval',
      branding,      locale,
    }), document.tenant_id);

    return this.knowledge.get(documentId, { manager, userId });
  }

  async approveWorkflow(
    idOrRef: string,
    body: any,
    userId: string,
    appBaseUrl: string | null | undefined,
    opts?: WorkflowMutationOptions,
  ) {
    const manager = this.getManager(opts);
    const documentId = await this.knowledge.resolveDocumentId(idOrRef, manager);
    await this.knowledge.lockDocumentRow(documentId, manager);
    await this.knowledge.assertDocumentReadable(documentId, manager, userId);
    const document = await manager.getRepository(Document).findOne({ where: { id: documentId } as any });
    if (!document) throw new NotFoundException('Document not found');

    const workflowView = await this.knowledge.getActiveWorkflow(documentId, manager);
    if (!workflowView) {
      throw new BadRequestException('No active workflow exists for this document');
    }

    const currentStage = workflowView.current_stage;
    if (!currentStage) {
      throw new BadRequestException('The active workflow is not awaiting a decision');
    }

    const workflow = await manager.getRepository(DocumentWorkflow).findOne({ where: { id: workflowView.id } as any });
    if (!workflow) throw new NotFoundException('Workflow not found');

    const participant = await this.getPendingWorkflowParticipantOrThrow(workflow.id, userId, currentStage, manager);
    await this.assertDecisionOnTextRead(document, body, manager);
    const comment = await normalizeMarkdownRichText(body?.comment, { fieldName: 'comment' }) || null;

    participant.decision = 'approved';
    participant.comment = comment;
    participant.acted_at = new Date();
    await manager.getRepository(DocumentWorkflowParticipant).save(participant);

    await this.recordReviewStep(
      document,
      userId,
      'decision',
      `Approved as ${currentStage}${comment ? `: ${comment}` : ''}`,
      manager,
    );

    const pendingRows = await manager.query<Array<{ count: number }>>(
      `SELECT count(*)::int AS count
       FROM document_workflow_participants
       WHERE workflow_id = $1
         AND stage = $2
         AND decision = 'pending'`,
      [workflow.id, currentStage],
    );
    const pendingCount = Number(pendingRows[0]?.count || 0);
    if (pendingCount > 0) {
      return this.knowledge.get(documentId, { manager, userId });
    }

    if (currentStage === 'reviewer') {
      const approverRows = await manager.query<Array<{ count: number }>>(
        `SELECT count(*)::int AS count
         FROM document_workflow_participants
         WHERE workflow_id = $1
           AND stage = 'approver'`,
        [workflow.id],
      );
      const approverCount = Number(approverRows[0]?.count || 0);
      if (approverCount > 0) {
        workflow.status = 'pending_approval';
        await manager.getRepository(DocumentWorkflow).save(workflow);
        await this.recordReviewStep(document, userId, 'change', 'Review stage completed. Approval requested.', manager);

        const documentUrl = this.knowledge.buildKnowledgeDocumentUrl(appBaseUrl, document.item_number);
        const actorName = await this.knowledge.getUserDisplayName(userId, manager);
        const recipients = await this.knowledge.getWorkflowParticipantEmails(manager, workflow.id, 'approver');
        await this.knowledge.sendWorkflowEmail(recipients, (locale, branding) => buildKnowledgeWorkflowRequestedEmail({
          documentRef: `DOC-${document.item_number}`,
          documentTitle: document.title,
          documentUrl,
          requesterName: actorName,
          stage: 'approval',
          branding,          locale,
        }), document.tenant_id);
        return this.knowledge.get(documentId, { manager, userId });
      }
      await this.finalizeWorkflowReviewed(document, workflow, userId, appBaseUrl, manager);
      return this.knowledge.get(documentId, { manager, userId });
    }

    await this.finalizeWorkflowApproved(document, workflow, userId, appBaseUrl, manager);
    return this.knowledge.get(documentId, { manager, userId });
  }

  async requestWorkflowChanges(
    idOrRef: string,
    body: any,
    userId: string,
    appBaseUrl: string | null | undefined,
    opts?: WorkflowMutationOptions,
  ) {
    const manager = this.getManager(opts);
    const documentId = await this.knowledge.resolveDocumentId(idOrRef, manager);
    await this.knowledge.lockDocumentRow(documentId, manager);
    await this.knowledge.assertDocumentReadable(documentId, manager, userId);
    const document = await manager.getRepository(Document).findOne({ where: { id: documentId } as any });
    if (!document) throw new NotFoundException('Document not found');

    const workflowView = await this.knowledge.getActiveWorkflow(documentId, manager);
    if (!workflowView) {
      throw new BadRequestException('No active workflow exists for this document');
    }

    const currentStage = workflowView.current_stage;
    if (!currentStage) {
      throw new BadRequestException('The active workflow is not awaiting a decision');
    }

    const comment = await normalizeMarkdownRichText(body?.comment, { fieldName: 'comment' }) || '';
    if (!comment.trim()) {
      throw new BadRequestException('A comment is required when requesting changes');
    }

    const workflow = await manager.getRepository(DocumentWorkflow).findOne({ where: { id: workflowView.id } as any });
    if (!workflow) throw new NotFoundException('Workflow not found');

    const participant = await this.getPendingWorkflowParticipantOrThrow(workflow.id, userId, currentStage, manager);
    await this.assertDecisionOnTextRead(document, body, manager);
    participant.decision = 'changes_requested';
    participant.comment = comment;
    participant.acted_at = new Date();
    await manager.getRepository(DocumentWorkflowParticipant).save(participant);

    workflow.status = 'changes_requested';
    workflow.completed_at = new Date();
    await manager.getRepository(DocumentWorkflow).save(workflow);

    await this.closeReviewWithoutPublishing(document, userId, 'decision', `Changes requested by ${currentStage}: ${comment}`, manager);

    const documentUrl = this.knowledge.buildKnowledgeDocumentUrl(appBaseUrl, document.item_number);
    const actorName = await this.knowledge.getUserDisplayName(userId, manager);
    const recipients = await this.knowledge.getDocumentNotificationRecipients(
      manager,
      document.id,
      [workflow.requested_by],
      document.status === 'published' ? workflowView : null,
    );
    await this.knowledge.sendWorkflowEmail(recipients, (locale, branding) => buildKnowledgeWorkflowChangesRequestedEmail({
      documentRef: `DOC-${document.item_number}`,
      documentTitle: document.title,
      documentUrl,
      actorName,
      comment,
      branding,      locale,
    }), document.tenant_id);

    return this.knowledge.get(documentId, { manager, userId });
  }

  async cancelWorkflowReview(
    idOrRef: string,
    userId: string,
    appBaseUrl: string | null | undefined,
    opts?: WorkflowMutationOptions,
  ) {
    const manager = this.getManager(opts);
    const documentId = await this.knowledge.resolveDocumentId(idOrRef, manager);
    await this.knowledge.lockDocumentRow(documentId, manager);
    await this.knowledge.assertDocumentReadable(documentId, manager, userId);
    const document = await manager.getRepository(Document).findOne({ where: { id: documentId } as any });
    if (!document) throw new NotFoundException('Document not found');

    const workflowView = await this.knowledge.getActiveWorkflow(documentId, manager);
    if (!workflowView) {
      throw new BadRequestException('No active workflow exists for this document');
    }

    const workflow = await manager.getRepository(DocumentWorkflow).findOne({ where: { id: workflowView.id } as any });
    if (!workflow) throw new NotFoundException('Workflow not found');

    await this.assertWorkflowCancellationAllowed(
      documentId,
      workflow.id,
      workflowView.current_stage || null,
      userId,
      manager,
    );

    workflow.status = 'cancelled';
    workflow.completed_at = new Date();
    await manager.getRepository(DocumentWorkflow).save(workflow);

    await this.closeReviewWithoutPublishing(document, userId, 'change', 'Review cancelled', manager);

    const participantEmails = await manager.query<Array<{ email: string; locale: string | null }>>(
      `SELECT DISTINCT u.email, u.locale
       FROM document_workflow_participants p
       JOIN users u ON u.id = p.user_id AND u.tenant_id = p.tenant_id
       WHERE p.workflow_id = $1
         AND coalesce(u.status, '') = 'enabled'
         AND coalesce(u.email, '') <> ''`,
      [workflow.id],
    );
    const recipients = new Map<string, { email: string; locale: string | null }>();
    for (const recipient of await this.knowledge.getDocumentNotificationRecipients(
      manager,
      document.id,
      [workflow.requested_by, userId],
      document.status === 'published' ? workflowView : null,
    )) {
      recipients.set(recipient.email, recipient);
    }
    for (const row of participantEmails) {
      const email = String(row.email || '').trim();
      if (email && !recipients.has(email)) {
        recipients.set(email, { email, locale: row.locale ?? null });
      }
    }

    const documentUrl = this.knowledge.buildKnowledgeDocumentUrl(appBaseUrl, document.item_number);
    const actorName = await this.knowledge.getUserDisplayName(userId, manager);
    await this.knowledge.sendWorkflowEmail(Array.from(recipients.values()), (locale, branding) => buildKnowledgeWorkflowCancelledEmail({
      documentRef: `DOC-${document.item_number}`,
      documentTitle: document.title,
      documentUrl,
      actorName,
      branding,      locale,
    }), document.tenant_id);

    return this.knowledge.get(documentId, { manager, userId });
  }
}
