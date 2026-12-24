import React from 'react';
import { Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';
import RelationSections from '../../../components/workspace/relations/RelationSections';
import type { SectionSpec } from '../../../components/workspace/relations/types';
import { RelationRef, type RelationsColumn } from '../../../components/workspace/RelationsTable';
import { buildItemPath } from '../../../utils/item-ref';
import { searchKnowledgeRelationOptions, type RelationKey, type RelationOption, type RelationSelections } from './knowledgeChoices';

/** The reference the server puts before the name of a linked record ("PRJ-3 - ...", "INC-1 · ..."). */
const REFERENCED_NAME = /^((?:PRJ|REQ|T|INC)-\d+) [-·] (.+)$/;

const WORDS = 'it:workspace.application.relations';

/** Each family's page, opened on its first tab where the record's address names one, and its words. */
const RECORDS: Record<RelationKey, { type: Parameters<typeof buildItemPath>[0]; tab: string; empty: string; search: string }> = {
  applications: { type: 'application', tab: '/overview', empty: `${WORDS}.empty.applications`, search: `${WORDS}.search.applications` },
  assets: { type: 'asset', tab: '/overview', empty: `${WORDS}.empty.assets`, search: `${WORDS}.search.assets` },
  projects: { type: 'project', tab: '', empty: `${WORDS}.empty.projects`, search: `${WORDS}.search.projects` },
  requests: { type: 'request', tab: '', empty: `${WORDS}.empty.requests`, search: `${WORDS}.search.requests` },
  tasks: { type: 'task', tab: '', empty: `${WORDS}.empty.tasks`, search: `${WORDS}.searchTasks` },
  incidents: {
    type: 'incident', tab: '/overview',
    empty: 'it:workspace.technology.relations.empty.incidents', search: 'it:workspace.technology.relations.search.incidents',
  },
};

type LinkedRecord = { id: string; reference: string | null; name: string; href: string };

function linkedRecord(family: RelationKey, entry: RelationOption): LinkedRecord {
  const [, reference = null, name = entry.label] = REFERENCED_NAME.exec(entry.label) ?? [];
  const { type, tab } = RECORDS[family];
  return { id: entry.id, reference, name, href: `${buildItemPath(type, reference ?? entry.id)}${tab}` };
}

type Props = {
  /** The families the person reads, as the document returned them: only these show. */
  relationKeys: RelationKey[];
  relationSelections: RelationSelections;
  onLink: (family: RelationKey, record: RelationOption, linked: boolean) => void;
  /** The links may be changed: the person writes the document, and no other record manages it. */
  canEdit: boolean;
  /** The tooltip of a document its own record manages. */
  hint?: string;
  /** A record leaves the page: the page saves what is pending first. */
  onFollowLink: (event: React.MouseEvent, to: string) => void;
};

/** The records a document is linked to: one table per family, whose Add and unlink are saved at once. */
export default function KnowledgeRelationsTab({ relationKeys, relationSelections, onLink, canEdit, hint, onFollowLink }: Props) {
  const { t } = useTranslation(['knowledge', 'it']);

  const nameColumn: RelationsColumn<LinkedRecord> = { key: 'name', header: t(`${WORDS}.columns.name`), render: (row) => row.name };
  const referenceColumn: RelationsColumn<LinkedRecord> = {
    key: 'ref',
    header: t(`${WORDS}.columns.ref`),
    width: 72,
    render: (row) => <RelationRef>{row.reference}</RelationRef>,
  };
  const sections = relationKeys.map((family): SectionSpec<LinkedRecord> => {
    const rows = relationSelections[family].map((entry) => linkedRecord(family, entry));
    return {
      kind: family,
      title: t(`sidebar.relations.labels.${family}`),
      hint,
      empty: t(RECORDS[family].empty),
      searchPlaceholder: t(RECORDS[family].search),
      rows,
      columns: rows.some((row) => row.reference) ? [referenceColumn, nameColumn] : [nameColumn],
      href: (row) => row.href,
      label: (row) => row.name,
      search: (q, signal) => searchKnowledgeRelationOptions(family, q, signal),
    };
  });

  // The table opens a row by itself: the page takes the click first.
  const openRow = (event: React.MouseEvent) => {
    const target = event.target as HTMLElement;
    const href = !target.closest('button') && target.closest<HTMLElement>('tr[data-href]')?.dataset.href;
    if (!href) return;
    onFollowLink(event, href);
    if (event.defaultPrevented) event.stopPropagation();
  };
  return (
    <Stack spacing={3} sx={{ pt: 1 }} onClickCapture={openRow}>
      <RelationSections
        sections={sections}
        loaded
        canEdit={canEdit}
        searchKeyPrefix="knowledge"
        onLink={(kind, id, label) => onLink(kind as RelationKey, { id, label: label ?? id }, true)}
        onUnlink={(kind, id) => {
          const record = relationSelections[kind as RelationKey].find((entry) => entry.id === id);
          if (record) onLink(kind as RelationKey, record, false);
        }}
      />
    </Stack>
  );
}
