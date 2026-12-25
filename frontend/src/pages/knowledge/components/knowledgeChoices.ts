import { useQuery } from '@tanstack/react-query';
import api from '../../../api';
import type { FolderNode } from './folderTree';

/** The families of records a document's selectors link. */
export type RelationKey = 'applications' | 'assets' | 'projects' | 'requests' | 'tasks' | 'incidents';
export type RelationOption = { id: string; label: string };
export type RelationSelections = Record<RelationKey, RelationOption[]>;

export type ContributorAssignments = {
  owner_user_id: string | null;
  author_user_ids: string[];
  reviewer_user_ids: string[];
  approver_user_ids: string[];
};
export type KnowledgeContributorOption = {
  id: string;
  email: string;
  first_name?: string | null;
  last_name?: string | null;
  label: string;
};
export type KnowledgeDocumentTypeOption = {
  id: string;
  name: string;
  is_active: boolean;
  is_default: boolean;
  is_system: boolean;
};
export type ClassificationRow = {
  category_id: string;
  stream_id: string | null;
};
export type ClassificationResponse = {
  categories: Array<{ id: string; name: string; is_active?: boolean }>;
  streams: Array<{ id: string; name: string; category_id: string; is_active?: boolean }>;
};

const EMPTY_CONTRIBUTOR_OPTIONS: KnowledgeContributorOption[] = [];
const EMPTY_RELATION_OPTIONS: RelationOption[] = [];

/** The order of a family's options; the server's own for a family without one. */
const RELATION_SORTS: Partial<Record<RelationKey, string>> = {
  applications: 'name:ASC',
  assets: 'name:ASC',
  projects: 'name:ASC',
  requests: 'name:ASC',
  tasks: 'created_at:DESC',
};

/** The server's label wins: it is the email when another account shares the name. */
export function contributorLabel(option: KnowledgeContributorOption): string {
  const fullName = [option.first_name, option.last_name].map((part) => String(part || '').trim()).filter(Boolean).join(' ');
  return String(option.label || '').trim() || fullName || option.email || option.id;
}

export function useKnowledgeFolderTree(libraryId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['knowledge-folders-tree', libraryId],
    queryFn: async () => (
      await api.get('/knowledge-folders/tree', { params: { library_id: libraryId } })
    ).data as { items?: FolderNode[] },
    enabled: enabled && !!libraryId,
  });
}

export function useKnowledgeDocumentTypes(enabled = true) {
  return useQuery({
    queryKey: ['knowledge-types'],
    queryFn: async () => (await api.get('/knowledge-types')).data as KnowledgeDocumentTypeOption[],
    enabled,
  });
}

/** `enabled: false` asks for nothing: it follows what the open properties panel has read. */
export function useKnowledgeContributorOptions(enabled: boolean): KnowledgeContributorOption[] {
  const { data } = useQuery({
    queryKey: ['knowledge-contributor-options'],
    queryFn: async () => (await api.get('/knowledge/contributor-options')).data as KnowledgeContributorOption[],
    enabled,
    staleTime: 5 * 60 * 1000,
  });
  return data ?? EMPTY_CONTRIBUTOR_OPTIONS;
}

export function useKnowledgeClassificationOptions(enabled: boolean) {
  return useQuery({
    queryKey: ['knowledge-classification-options'],
    queryFn: async () => (await api.get('/knowledge/classification-options')).data as ClassificationResponse,
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

export function useKnowledgeRelationOptions(family: RelationKey, search: string, enabled: boolean): RelationOption[] {
  const { data } = useQuery({
    queryKey: ['knowledge-relation-options', family, search],
    queryFn: async () => {
      const res = await api.get<{ items: RelationOption[] }>(`/knowledge/relation-options/${family}`, {
        params: { q: search || undefined, limit: 50, sort: RELATION_SORTS[family] },
      });
      return (res.data.items || []).map((row) => ({ id: row.id, label: row.label || row.id }));
    },
    enabled,
    staleTime: 60_000,
  });
  return data ?? EMPTY_RELATION_OPTIONS;
}
