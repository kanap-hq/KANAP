import React from 'react';
import { Alert } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow } from '../../../components/design';
import { useKnowledgeContributorOptions } from './knowledgeChoices';
import KnowledgePeopleField, { meFirst } from './KnowledgePeopleField';

export type ReviewPeople = { reviewer_ids: string[]; approver_ids: string[] };

type Props = {
  /** The reviewers and approvers of the document, asked unless the person takes them off. */
  documentPeople: ReviewPeople;
  currentUserId: string | null;
  pending: boolean;
  refusal: string | null;
  onRequest: (people: ReviewPeople) => void;
  onClose: () => void;
};

/** Who is asked to review a document, and for what: an opinion, or its publication. */
export default function KnowledgeReviewRequestDialog({ documentPeople, currentUserId, pending, refusal, onRequest, onClose }: Props) {
  const { t } = useTranslation(['knowledge']);
  const options = useKnowledgeContributorOptions(true);
  const people = React.useMemo(() => meFirst(options, currentUserId), [currentUserId, options]);
  const [chosen, setChosen] = React.useState(documentPeople);
  // A person of the document whose account is disabled is not among the choices: nobody can ask them.
  const askable = (ids: string[]) => ids.filter((id) => people.some((row) => row.id === id));
  const asked = { reviewer_ids: askable(chosen.reviewer_ids), approver_ids: askable(chosen.approver_ids) };

  return (
    <KanapDialog
      open
      title={t('workspace.actions.requestReview')}
      onClose={onClose}
      onSave={() => onRequest(asked)}
      saveLabel={t('workspace.actions.requestReview')}
      saveDisabled={asked.reviewer_ids.length + asked.approver_ids.length === 0}
      saveLoading={pending}
      closeDisabled={pending}
      notice={refusal ? <Alert severity="error">{refusal}</Alert> : undefined}
    >
      <PropertyRow label={t('sidebar.contributors.fields.reviewers')} hint={t('workspace.review.reviewersHint')}>
        <KnowledgePeopleField
          role="reviewers"
          people={people}
          currentUserId={currentUserId}
          value={asked.reviewer_ids}
          onChange={(reviewer_ids) => setChosen((prev) => ({ ...prev, reviewer_ids }))}
        />
      </PropertyRow>
      <PropertyRow label={t('sidebar.contributors.fields.approvers')} hint={t('workspace.review.approversHint')}>
        <KnowledgePeopleField
          role="approvers"
          people={people}
          currentUserId={currentUserId}
          value={asked.approver_ids}
          onChange={(approver_ids) => setChosen((prev) => ({ ...prev, approver_ids }))}
        />
      </PropertyRow>
    </KanapDialog>
  );
}
