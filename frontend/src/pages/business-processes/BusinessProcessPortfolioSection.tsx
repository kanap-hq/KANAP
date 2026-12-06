import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { RelationRef, RelationsEmpty, RelationsSection, RelationsTable, type RelationsColumn } from '../../components/workspace/RelationsTable';
import BusinessProcessVia, { type ViaProcess } from '../../components/fields/BusinessProcessVia';
import { DASH, pathOf, refOf } from '../../components/workspace/relations/helpers';

type PortfolioRow = {
  id: string;
  item_number: number | null;
  name: string;
  status: string | null;
  via?: ViaProcess | null;
};

const KINDS = {
  request: {
    title: 'businessProcesses.portfolio.sections.requests',
    empty: 'businessProcesses.portfolio.empty.requests',
  },
  project: {
    title: 'businessProcesses.portfolio.sections.projects',
    empty: 'businessProcesses.portfolio.empty.projects',
  },
} as const;

type Kind = keyof typeof KINDS;

export const businessProcessPortfolioKey = (id: string) => ['business-process-portfolio', id] as const;

/**
 * The requests and the projects a business process carries (lot N3), read only: the link is written
 * on the request and the project side, in their Relations tabs. One dense table per kind, each row
 * opening its record and naming the sub-process it comes from.
 *
 * A process shows what it carries and what its sub-processes carry, at every level. A section is
 * absent when the server sends no list for it (`null`: the person cannot read that module), and one
 * line when the process carries nothing.
 */
export default function BusinessProcessPortfolioSection({ id }: { id: string }) {
  const { t } = useTranslation(['master-data', 'common', 'portfolio']);
  const { data } = useQuery({
    queryKey: businessProcessPortfolioKey(id),
    queryFn: async () => (await api.get<{ requests: PortfolioRow[] | null; projects: PortfolioRow[] | null }>(
      `/business-processes/${id}/portfolio`,
    )).data,
  });

  const columns = (kind: Kind): Array<RelationsColumn<PortfolioRow>> => [
    { key: 'ref', header: t('businessProcesses.portfolio.columns.ref'), width: 72, render: (row) => <RelationRef>{refOf(kind, row.item_number) ?? DASH}</RelationRef> },
    { key: 'name', header: t('businessProcesses.portfolio.columns.name'), render: (row) => row.name },
    {
      key: 'status',
      header: t('businessProcesses.portfolio.columns.status'),
      width: 120,
      hideOrder: 1,
      render: (row) => (row.status ? t(`portfolio:statuses.${kind}.${row.status}`, { defaultValue: row.status }) : DASH),
    },
    // Wraps inside its 180px, the rule of every other « Via » column of the app: a sub-process name
    // that does not fit breaks on a second line instead of being cut by the ellipsis.
    { key: 'via', header: t('businessProcesses.portfolio.columns.via'), width: 180, wrap: true, hideOrder: 2, render: (row) => <BusinessProcessVia via={row.via} dash={DASH} /> },
  ];

  const section = (kind: Kind, rows: PortfolioRow[] | null) => {
    if (rows === null) return null;
    const title = t(KINDS[kind].title);
    return (
      <RelationsSection key={kind} title={title} count={rows.length}>
        {rows.length === 0 ? (
          <RelationsEmpty>{t(KINDS[kind].empty)}</RelationsEmpty>
        ) : (
          <RelationsTable
            ariaLabel={title}
            columns={columns(kind)}
            rows={rows}
            rowKey={(row) => row.id}
            rowHref={(row) => pathOf(kind, row)}
          />
        )}
      </RelationsSection>
    );
  };

  if (!data || (data.requests === null && data.projects === null)) return null;

  // No container of its own: the page spaces the sections of the Relations tab from one Stack, so
  // that every section sits at the same distance from the one above it.
  return (
    <>
      {section('request', data.requests)}
      {section('project', data.projects)}
    </>
  );
}