import React from 'react';
import { Box, Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { PropertyRow } from '../../../components/design';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';
import { RelationRef, RelationsEmpty, RelationsSection, RelationsTable, type RelationsColumn } from '../../../components/workspace/RelationsTable';
import { buildItemPath } from '../../../utils/item-ref';
import { useKnowledgeRelationOptions, type RelationKey, type RelationOption, type RelationSelections } from './knowledgeChoices';

/** The reference the server puts before the name of a linked record ("PRJ-3 - ...", "INC-1 · ..."). */
const REFERENCED_NAME = /^((?:PRJ|REQ|T|INC)-\d+) [-·] (.+)$/;

/** Each family's page, opened on its first tab where the record's address names one. */
const RECORDS: Record<RelationKey, { type: Parameters<typeof buildItemPath>[0]; tab: string; empty: string }> = {
  applications: { type: 'application', tab: '/overview', empty: 'it:workspace.application.relations.empty.applications' },
  assets: { type: 'asset', tab: '/overview', empty: 'it:workspace.application.relations.empty.assets' },
  projects: { type: 'project', tab: '', empty: 'it:workspace.application.relations.empty.projects' },
  requests: { type: 'request', tab: '', empty: 'it:workspace.application.relations.empty.requests' },
  tasks: { type: 'task', tab: '', empty: 'it:workspace.application.relations.empty.tasks' },
  incidents: { type: 'incident', tab: '/overview', empty: 'it:workspace.technology.relations.empty.incidents' },
};

type LinkedRecord = { id: string; reference: string | null; name: string; href: string };

function linkedRecord(family: RelationKey, entry: RelationOption): LinkedRecord {
  const [, reference = null, name = entry.label] = REFERENCED_NAME.exec(entry.label) ?? [];
  const { type, tab } = RECORDS[family];
  return { id: entry.id, reference, name, href: `${buildItemPath(type, reference ?? entry.id)}${tab}` };
}

/** The selector of one family of linked records. Its options load once it opens. */
function RelationField({ family, value, onChange }: {
  family: RelationKey;
  value: RelationOption[];
  onChange: (key: RelationKey, values: RelationOption[]) => void;
}) {
  const { t } = useTranslation(['knowledge']);
  const [opened, setOpened] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const options = useKnowledgeRelationOptions(family, search, opened);
  const label = t(`sidebar.relations.labels.${family}`);
  const searchLabel = t('sidebar.relations.search', { value: label });
  return (
    <PropertyRow label={label}>
      <MultiChoiceField
        size="small"
        options={[...options, ...value.filter((entry) => !options.some((option) => option.id === entry.id))]}
        value={value.map((entry) => options.find((option) => option.id === entry.id) ?? entry)}
        onChange={(values) => onChange(family, values)}
        onInputChange={(_, text) => setSearch(text)}
        onOpen={() => setOpened(true)}
        isOptionEqualToValue={(option, entry) => option.id === entry.id}
        getOptionLabel={(option) => option.label}
        placeholder={searchLabel}
        searchPlaceholder={searchLabel}
        ariaLabel={label}
      />
    </PropertyRow>
  );
}

type Props = {
  /** The families the person reads, as the document returned them: only these show. */
  relationKeys: RelationKey[];
  relationSelections: RelationSelections;
  onRelationSelectionsChange: (key: RelationKey, values: RelationOption[]) => void;
  /** The links may be changed: the person writes the document, and no other record manages it. */
  canEdit: boolean;
  /** The tooltip of a document its own record manages. */
  hint?: string;
  /** A record leaves the page: the page saves first when the document is being written. */
  onFollowLink: (event: React.MouseEvent, to: string) => void;
};

/** The records a document is linked to: one table per family, or its selectors while it is written. */
export default function KnowledgeRelationsTab({ relationKeys, relationSelections, onRelationSelectionsChange, canEdit, hint, onFollowLink }: Props) {
  const { t } = useTranslation(['knowledge', 'it']);

  if (canEdit) {
    return (
      <Box sx={{ pt: 1, maxWidth: 640 }}>
        {relationKeys.map((key) => (
          <RelationField key={key} family={key} value={relationSelections[key]} onChange={onRelationSelectionsChange} />
        ))}
      </Box>
    );
  }

  const columns: Array<RelationsColumn<LinkedRecord>> = [
    { key: 'name', header: t('it:workspace.application.relations.columns.name'), render: (row) => row.name },
  ];
  const referenceColumn: RelationsColumn<LinkedRecord> = {
    key: 'ref',
    header: t('it:workspace.application.relations.columns.ref'),
    width: 72,
    render: (row) => <RelationRef>{row.reference}</RelationRef>,
  };
  // The table opens a row by itself: the page takes the click first.
  const openRow = (event: React.MouseEvent) => {
    const href = (event.target as HTMLElement).closest<HTMLElement>('tr[data-href]')?.dataset.href;
    if (!href) return;
    onFollowLink(event, href);
    if (event.defaultPrevented) event.stopPropagation();
  };
  return (
    <Stack spacing={3} sx={{ pt: 1 }} onClickCapture={openRow}>
      {relationKeys.map((key) => {
        const rows = relationSelections[key].map((entry) => linkedRecord(key, entry));
        const title = t(`sidebar.relations.labels.${key}`);
        return (
          <RelationsSection key={key} title={title} count={rows.length} hint={hint}>
            {rows.length === 0 ? <RelationsEmpty>{t(RECORDS[key].empty)}</RelationsEmpty> : (
              <RelationsTable
                ariaLabel={title}
                columns={rows.some((row) => row.reference) ? [referenceColumn, ...columns] : columns}
                rows={rows}
                rowKey={(row) => row.id}
                rowHref={(row) => row.href}
                linkRows
              />
            )}
          </RelationsSection>
        );
      })}
    </Stack>
  );
}
