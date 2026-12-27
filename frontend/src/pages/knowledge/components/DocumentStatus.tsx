import { useTranslation } from 'react-i18next';
import { KNOWLEDGE_STATUS_COLORS } from '../../../utils/statusColors';
import DotLabel from './DotLabel';

/** The status of a document; the review of a published one, which stays published, is said beside it. */
export default function DocumentStatus({ status, inReview }: { status: string; inReview: boolean }) {
  const { t } = useTranslation(['knowledge']);
  const shown = status || 'draft';
  return (
    <>
      <DotLabel color={KNOWLEDGE_STATUS_COLORS[shown]} label={t(`statuses.${shown}`)} />
      {inReview && shown !== 'in_review' && (
        <DotLabel color={KNOWLEDGE_STATUS_COLORS.in_review} label={t('statuses.in_review')} />
      )}
    </>
  );
}
