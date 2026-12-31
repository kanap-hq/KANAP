import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import type { InventoryNamedTarget, InventorySoftware } from '../../../api/endpoints/inventory';
import { useAuth } from '../../../auth/AuthContext';
import { screenLanguage } from '../../../components/csv/readings';
import { useFeatures } from '../../../config/FeaturesContext';
import ChoiceDialog, { type Choice } from './ChoiceDialog';
import { K, publisherName, targetKind } from './inventoryText';

const FOUND = 20;

type Technology = { id: string; reference: string | null; name: string; editor: string | null };
type CatalogEntry = { key: string; kind?: 'technology' | 'utility'; name: string; editor: string | null; completes?: string | null; completes_id?: string | null };
type CveName = { vendor: string; product: string; name: string; editor: string | null; technology: { id: string; reference: string; name: string } | null };
type Application = { id: string; name: string; sequential_id?: string | null };

/** `completes`: the reference of the record that the choice of this entry of the catalog fills in. */
type Found = { target: InventoryNamedTarget; completes?: string };

/** What the search finds: technologies, utilities, the catalog, the names of CVE.org, then the applications the person may write. */
async function search(q: string, language: string, sources: { cveNames: boolean; applications: boolean }): Promise<Found[]> {
  const records = (path: string) => api.get<{ items?: Technology[] }>(path, { params: { q, limit: FOUND, sort: 'name:ASC' } }).then(({ data }) => data.items ?? []);
  const [technologies, utilities, catalog, cveNames, applications] = await Promise.all([
    records('/technologies'),
    records('/utilities'),
    api.get<{ items?: CatalogEntry[] }>('/technologies/catalog', { params: { q, language } }).then(({ data }) => data.items ?? []),
    sources.cveNames ? api.get<{ items?: CveName[] }>('/technologies/cve-names', { params: { q } }).then(({ data }) => data.items ?? []) : [],
    sources.applications ? api.get<{ items?: Application[] }>('/applications', { params: { q, limit: FOUND, sort: 'name:ASC' } }).then(({ data }) => data.items ?? []) : [],
  ]);
  const entries = catalog.slice(0, FOUND);
  // A record that an entry completes has one line, the entry's.
  const completed = new Set(entries.flatMap(({ completes_id }) => completes_id ?? []));
  const known = new Set([...[...technologies, ...utilities].map(({ id }) => id), ...completed]);
  const own = (records: Technology[]) => records.filter(({ id }) => !completed.has(id));
  const targets: InventoryNamedTarget[] = [
    ...own(technologies).map(({ id, reference, name, editor }) => ({ kind: 'technology' as const, id, reference, name, editor })),
    ...own(utilities).map(({ id, reference, name, editor }) => ({ kind: 'technology' as const, as: 'utility' as const, id, reference, name, editor })),
    ...applications.map(({ id, name, sequential_id }) => ({ kind: 'application' as const, id, reference: sequential_id ?? null, name })),
    ...entries.map(({ key, kind, name, editor }) => ({ kind: 'catalog' as const, key, name, editor, ...(kind === 'utility' ? { as: kind } : {}) })),
    ...cveNames.filter(({ technology }) => !technology || !known.has(technology.id)).map(({ vendor, product, name, editor, technology }) => (
      technology
        ? { kind: 'technology' as const, id: technology.id, reference: technology.reference, name: technology.name, editor }
        : { kind: 'cve_name' as const, vendor, product, name, editor }
    )),
  ];
  const completes = new Map(entries.map((entry) => [entry.key, entry.completes ?? undefined]));
  return targets.map((target) => ({ target, completes: target.kind === 'catalog' ? completes.get(target.key) : undefined }));
}

/** What a software is: its proposals, anything a search finds, or a new record of one of the three types. */
export default function SoftwarePicker({ row, onPick, onIgnore, onClose }: {
  row: InventorySoftware;
  onPick: (target: InventoryNamedTarget) => void;
  /** Present where the row has no such answer beside it. */
  onIgnore?: () => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation('it');
  const { hasLevel } = useAuth();
  const { config } = useFeatures();
  const [q, setQ] = React.useState('');
  const language = screenLanguage(i18n.resolvedLanguage || i18n.language);
  const applications = hasLevel('applications', 'member');
  const { cveNames } = config.features;
  const found = useQuery({
    queryKey: ['inventory-target-search', q, language, cveNames, applications],
    queryFn: () => search(q, language, { cveNames, applications }),
    enabled: q.length >= 2,
    placeholderData: (previous) => previous,
  });

  const choice = (target: InventoryNamedTarget, key: string, more: Array<string | null | false> = [], completes?: string): Choice => ({
    key,
    label: target.name,
    detail: [completes ? t('pages.technologies.create.completes', { reference: completes }) : targetKind(t, target), 'editor' in target && publisherName(target.editor) ? t(`${K}picker.publisher`, { name: publisherName(target.editor) }) : null, ...more].filter(Boolean).join(' · '),
    onPick: () => onPick(target),
  });
  const newName = q || row.name;
  const editor = publisherName(row.publisher) || null;
  const created = (hint: string) => [newName, editor && t(`${K}picker.publisher`, { name: editor }), hint].filter(Boolean).join(' · ');
  return (
    <ChoiceDialog
      title={t(`${K}picker.softwareTitle`, { name: row.name })}
      subtitle={[row.versions.map(({ version }) => version).filter(Boolean).join(', '), publisherName(row.publisher)].filter(Boolean).join(' · ') || undefined}
      searchLabel={t(`${K}picker.searchSoftware`)}
      onSearch={setQ}
      searching={found.isFetching}
      failed={found.isError && !found.isFetching}
      onClose={onClose}
      sections={[
        {
          key: 'proposals',
          label: t(`${K}picker.proposals`),
          choices: !q ? row.candidates.map((candidate) => choice(candidate, `candidate:${candidate.choice}`, [
            candidate.choice === row.suggested && row.decision_note,
            candidate.same_publisher === false && t(`${K}picker.otherPublisher`),
            (candidate.known_cves ?? 0) > 0 && t(`${K}picker.knownCves`, { count: candidate.known_cves ?? 0 }),
          ])) : [],
        },
        { key: 'results', label: t(`${K}picker.results`), choices: q.length >= 2 ? (found.data ?? []).map(({ target, completes }, index) => choice(target, `found:${index}`, [], completes)) : [] },
        { key: 'new', label: t(`${K}picker.new`), choices: [
          { key: 'new', label: t(`${K}proposal.new`), detail: created(t(`${K}picker.newTechnologyHint`)), onPick: () => onPick({ kind: 'new', name: newName, editor, as: 'technology' }) },
          { key: 'new-utility', label: t(`${K}proposal.new_utility`), detail: created(t(`${K}picker.newUtilityHint`)), onPick: () => onPick({ kind: 'new', name: newName, editor, as: 'utility' }) },
          ...(applications ? [{
            key: 'new-application', label: t(`${K}proposal.new_application`), detail: created(t(`${K}picker.newApplicationHint`)), onPick: () => onPick({ kind: 'new_application', name: newName, editor }),
          }] : []),
        ] },
        { key: 'ignore', label: t(`${K}picker.otherwise`), choices: onIgnore ? [{ key: 'ignore', label: t(`${K}actions.ignore`), detail: t(`${K}picker.ignoreHint`), onPick: onIgnore }] : [] },
      ]}
    />
  );
}
