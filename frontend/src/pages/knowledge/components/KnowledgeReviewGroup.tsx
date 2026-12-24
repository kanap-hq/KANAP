import React from 'react';
import { Box, Button, Stack, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { PropertyGroup, PropertyRow } from '../../../components/design';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDateTime } from '../../../lib/dateFormat';
import DotLabel from './DotLabel';

type Participant = { id: string; user_id: string; user_name?: string | null; stage: string; decision: string; comment?: string | null };

/** What the person decides on a review, kept by the page: closing the panel loses nothing of it. */
export type ReviewDecision = {
  /** The person is asked for a decision at the current stage. */
  canDecide: boolean;
  /** A decision is on its way. */
  pending: boolean;
  note: string;
  onNoteChange: (note: string) => void;
  onApprove: () => void;
  onRequestChanges: () => void;
};

type Props = {
  workflow: any;
  latestApprovedWorkflow: any;
  activities: any[];
  currentUserId: string | null;
  decision: ReviewDecision;
  /** The tooltip of a document its own record manages. */
  hint?: string;
};

// The server writes these activities in English; each is shown in the reader's language.
const WORKFLOW_ACTIVITIES: Record<string, string> = {
  'Review requested': 'reviewRequested',
  'Approval requested': 'approvalRequested',
  'Review stage completed. Approval requested.': 'approvalRequested',
  'Workflow approved and document published': 'approvedPublished',
  'Review cancelled': 'reviewCancelled',
};
const CHANGES_REQUESTED = /^Changes requested by [^:]+:\s*([\s\S]+)$/i;

/** The last three steps of the reviews among the document's activities, the latest first. */
function recentWorkflowActivity(activities: any[]) {
  return activities.flatMap((activity) => {
    if (activity?.type === 'comment') return [];
    const content = String(activity?.content || '').trim();
    const changes = CHANGES_REQUESTED.exec(content);
    const kind = changes ? 'changesRequested' : WORKFLOW_ACTIVITIES[content];
    return kind ? [{ id: activity.id, kind, actor: activity.author_name, detail: changes?.[1], at: activity.created_at }] : [];
  }).slice(0, 3);
}

/** The changes the last review asked for, until the next review: nothing happened to a review since. */
export function standingChangesRequest(activities: any[]) {
  const [last] = recentWorkflowActivity(activities);
  return last?.kind === 'changesRequested' ? last : null;
}

const secondarySx = { fontSize: 12, color: 'kanap.text.tertiary' } as const;

/** The review of a document: its stages and decisions while it runs, the changes it asked for, and the last approved version. */
export default function KnowledgeReviewGroup({ workflow, latestApprovedWorkflow, activities, currentUserId, decision, hint }: Props) {
  const { t } = useTranslation(['knowledge']);
  const locale = useLocale();
  const active = !!workflow?.is_active;
  const currentStage = workflow?.current_stage || null;
  const participants: Participant[] = active && Array.isArray(workflow.participants) ? workflow.participants : [];
  const reviewers = participants.filter((row) => row.stage === 'reviewer');
  const approvers = participants.filter((row) => row.stage === 'approver');
  const recent = React.useMemo(() => recentWorkflowActivity(activities), [activities]);
  const changesRequest = active ? null : standingChangesRequest(activities);

  let explanation: string | null = null;
  if (currentStage === 'reviewer') {
    explanation = approvers.length > 0 ? t('sidebar.workflow.messages.approversWaiting') : t('sidebar.workflow.messages.publishWhenReviewersApprove');
  } else if (currentStage === 'approver') {
    explanation = t('sidebar.workflow.messages.publishWhenApproversApprove');
  }

  const renderStage = (stage: 'reviewer' | 'approver', rows: Participant[]) => {
    if (rows.length === 0) return null;
    // The approvers wait for the reviewers.
    const waiting = stage === 'approver' && currentStage === 'reviewer';
    const counts = { approved: rows.filter((row) => row.decision === 'approved').length, total: rows.length };
    const undecided = waiting ? t('sidebar.workflow.values.waiting') : t('sidebar.workflow.values.pending');
    return (
      <PropertyRow label={stage === 'reviewer' ? t('sidebar.workflow.stage1Review', counts) : t('sidebar.workflow.stage2Approval', counts)}>
        <Stack spacing={0.5}>
          {currentStage === stage
            ? <DotLabel color="warning" label={t('sidebar.workflow.values.active')} />
            : counts.approved === counts.total
              ? <DotLabel color="success" label={t('sidebar.workflow.values.completed')} />
              : <DotLabel color="default" label={undecided} />}
          {rows.map((row) => (
            <Box key={row.id} sx={{ display: 'flex', alignItems: 'baseline', columnGap: 0.75, flexWrap: 'wrap' }}>
              <Box component="span" sx={{ flex: 1 }}>
                {row.user_name || t('shared.unknown')}
                {row.user_id === currentUserId && <Box component="span" sx={{ ml: 0.75, color: 'kanap.text.tertiary' }}>{t('sidebar.workflow.values.you')}</Box>}
              </Box>
              {row.decision === 'approved'
                ? <DotLabel color="success" label={t('sidebar.workflow.values.approved')} />
                : row.decision === 'changes_requested'
                  ? <DotLabel color="error" label={t('sidebar.workflow.values.changesRequested')} />
                  : <DotLabel color="default" label={undecided} />}
              {!!row.comment && <Box sx={{ ...secondarySx, width: '100%' }}>{row.comment}</Box>}
            </Box>
          ))}
        </Stack>
      </PropertyRow>
    );
  };

  return (
    <PropertyGroup>
      {active && (
        <PropertyRow label={t('sidebar.sections.workflow')} hint={hint}>
          <DotLabel
            color="warning"
            label={currentStage === 'approver' ? t('sidebar.workflow.values.awaitingApproval') : t('sidebar.workflow.values.awaitingReview')}
          />
          <Box>{t('sidebar.workflow.requestedBy', { user: workflow.requested_by_name || t('shared.unknown') })}</Box>
          {workflow.requested_at && <Box sx={secondarySx}>{formatShortDateTime(workflow.requested_at, locale)}</Box>}
          {explanation && <Box sx={{ ...secondarySx, mt: 0.5 }}>{explanation}</Box>}
        </PropertyRow>
      )}
      {changesRequest && (
        <PropertyRow label={t('sidebar.sections.workflow')} hint={hint}>
          <DotLabel color="error" label={t('sidebar.workflow.activity.changesRequested')} />
          <Box sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{changesRequest.detail}</Box>
          <Box sx={secondarySx}>{[changesRequest.actor, changesRequest.at && formatShortDateTime(changesRequest.at, locale)].filter(Boolean).join(' • ')}</Box>
        </PropertyRow>
      )}
      {renderStage('reviewer', reviewers)}
      {renderStage('approver', approvers)}
      {active && decision.canDecide && (
        <>
          <PropertyRow label={t('sidebar.workflow.fields.decisionNote')}>
            <TextField
              variant="standard"
              multiline
              minRows={2}
              value={decision.note}
              onChange={(event) => decision.onNoteChange(event.target.value)}
              placeholder={t('sidebar.workflow.fields.decisionNotePlaceholder')}
              fullWidth
            />
          </PropertyRow>
          <Stack direction="row" useFlexGap flexWrap="wrap" gap={1} sx={{ py: '5px' }}>
            <Button size="small" variant="action" onClick={decision.onApprove} disabled={decision.pending}>
              {t('sidebar.workflow.actions.approve')}
            </Button>
            <Button size="small" variant="action" onClick={decision.onRequestChanges} disabled={decision.pending || !decision.note.trim()}>
              {t('sidebar.workflow.actions.requestChanges')}
            </Button>
          </Stack>
        </>
      )}
      <PropertyRow label={t('sidebar.workflow.lastApprovedVersion')} hint={active || changesRequest ? undefined : hint}>
        {latestApprovedWorkflow
          ? formatShortDateTime(latestApprovedWorkflow.approved_at || latestApprovedWorkflow.requested_at, locale)
          : <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{t('sidebar.workflow.values.neverApproved')}</Box>}
      </PropertyRow>
      <PropertyRow label={t('sidebar.workflow.recentActivity')}>
        {recent.length === 0 ? (
          <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{t('sidebar.workflow.empty')}</Box>
        ) : (
          <Stack spacing={0.75}>
            {recent.map((entry) => (
              <Box key={entry.id}>
                <Box>{t(`sidebar.workflow.activity.${entry.kind}`)}{entry.actor ? ` • ${entry.actor}` : ''}</Box>
                {entry.at && <Box sx={secondarySx}>{formatShortDateTime(entry.at, locale)}</Box>}
              </Box>
            ))}
          </Stack>
        )}
      </PropertyRow>
    </PropertyGroup>
  );
}
