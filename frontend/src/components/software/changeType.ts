import type { QueryClient } from '@tanstack/react-query';
import api from '../../api';
import type { SoftwareKind } from '../../utils/softwareKind';

/** A record whose type changes: a technology, a utility or an application. */
export type TypeChangeItem = { kind: SoftwareKind; id: string; reference: string | null; name: string };

export type TypeChangeRefusal = { reason: string; count: number; fields?: string[]; files?: string[]; message?: string };

/** A count is `null` when the person cannot read its module. */
export type TypeChangeCounts = Record<string, number | null>;

export type TypeChangePreview = {
  kind: SoftwareKind;
  id: string;
  reference: string | null;
  name: string | null;
  /** The name the record will bear, when it is another one: that of the software the application follows. */
  new_name: string | null;
  /** The application that is there already: the record becomes its software, instead of a new application. */
  joins: { id: string; reference: string | null; name: string } | null;
  /** What the record adds to that software, when the application follows the same product already: the two become one. */
  adds: { versions: number; servers: number } | null;
  /** The others of the selection that are the same software: one record for all. */
  joined_with: Array<{ id: string; reference: string | null; name: string }>;
  kept: { versions: number; servers: number; vulnerabilities: number | null; applications: number };
  hidden: TypeChangeCounts;
  moved: TypeChangeCounts;
  lost: TypeChangeCounts;
  unlinked: { managed_documents: number };
  deployments: number;
  to_complete: string[];
  new_reference: string | null;
  refusals: TypeChangeRefusal[];
  undoable: boolean;
};

export type TypeChangeResult = {
  changed: Array<{ kind: SoftwareKind; id: string; reference: string | null; name: string; from: { kind: SoftwareKind; id: string; reference: string | null } }>;
  refused: Array<{ kind: SoftwareKind; id: string; reference: string | null; name: string | null; refusals: TypeChangeRefusal[] }>;
  /** The bodies that take the change back; empty when it cannot be undone. */
  undo: Array<{ to: SoftwareKind; items: AskedItem[] }>;
};

/** `family`: the one the record takes as a technology, when nobody gave it one. */
type AskedItem = Pick<TypeChangeItem, 'kind' | 'id'> & { family?: string };
const itemsOf = (items: readonly AskedItem[]) => items.map(({ kind, id, family }) => ({ kind, id, ...(family ? { family } : {}) }));

/** `application`: the one the record joins, the same product already, whatever its name. */
export type TypeChangeChoice = { application?: string };

export const previewTypeChange = async (to: SoftwareKind, items: TypeChangeItem[], choice: TypeChangeChoice = {}) => (
  await api.post<{ items: TypeChangePreview[] }>('/software-types/preview', { to, items: itemsOf(items), ...choice })
).data.items;

export const changeType = async (to: SoftwareKind, items: readonly AskedItem[], choice: TypeChangeChoice = {}) => (
  await api.post<TypeChangeResult>('/software-types/change', { to, items: itemsOf(items), ...choice })
).data;

const HEADS = ['application', 'app-filter-values', 'technolog', 'utilities', 'asset-technologies', 'asset-impact', 'vulnerabilities', 'grid-filter-values'];

/**
 * What shows a software anywhere is read again. `refetchType: 'none'` leaves it to the next screen: the
 * record on screen has just gone to another address.
 */
export const invalidateSoftware = (queryClient: QueryClient, refetchType: 'none' | 'active') => queryClient.invalidateQueries({
  predicate: ({ queryKey }) => HEADS.some((head) => String(queryKey[0]).startsWith(head)),
  refetchType,
});
