import { useTranslation } from 'react-i18next';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';
import { contributorLabel, type KnowledgeContributorOption } from './knowledgeChoices';

/** The person first, then the others in their order. */
export function meFirst(people: KnowledgeContributorOption[], currentUserId: string | null): KnowledgeContributorOption[] {
  const own = people.find((row) => row.id === currentUserId);
  return own ? [own, ...people.filter((row) => row !== own)] : people;
}

/** A person in a list of choices: the name only, and "me" for oneself. */
export function PersonOption({ person, currentUserId }: { person: KnowledgeContributorOption; currentUserId: string | null }) {
  const { t } = useTranslation(['knowledge', 'common']);
  return (
    <div style={{ fontWeight: 500 }}>
      {person.id === currentUserId ? `${contributorLabel(person)} ${t('common:selects.meSuffix')}` : contributorLabel(person)}
    </div>
  );
}

type Props = {
  role: 'authors' | 'reviewers' | 'approvers';
  /** The people to choose from, `meFirst`. */
  people: KnowledgeContributorOption[];
  currentUserId: string | null;
  value: string[];
  onChange: (ids: string[]) => void;
};

/** The people of a document under one role. */
export default function KnowledgePeopleField({ role, people, currentUserId, value, onChange }: Props) {
  const { t } = useTranslation(['knowledge']);
  return (
    <MultiChoiceField<KnowledgeContributorOption>
      size="small"
      options={people}
      value={value.map((id) => people.find((row) => row.id === id)).filter((row): row is KnowledgeContributorOption => !!row)}
      onChange={(rows) => onChange(rows.map((row) => row.id))}
      isOptionEqualToValue={(option, chosen) => option.id === chosen.id}
      getOptionLabel={contributorLabel}
      renderOption={(option) => <PersonOption person={option} currentUserId={currentUserId} />}
      separatorAfter={(option) => option.id === currentUserId && people.length > 1}
      placeholder={t(`sidebar.contributors.placeholders.${role}`)}
      ariaLabel={t(`sidebar.contributors.fields.${role}`)}
    />
  );
}
