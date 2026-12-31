import api from '../../../api';

/** A product Kadratis knows: an entry of its catalog, or a name published on CVE.org (`backend/src/technologies/known-products.service.ts`). */
export type KnownProductTarget = { kind: 'catalog'; key: string } | { kind: 'cve_name'; vendor: string; product: string };
export type KnownProduct = { target: KnownProductTarget; name: string; editor: string | null };
export type ProductRecord = { id: string; kind: 'technology' | 'utility'; reference: string; name: string };
/** `record`: the technology or the utility that is this product already. */
export type KnownProductChoice = KnownProduct & { record: ProductRecord | null };

/** A product whose name is close to a software's, with what its vulnerabilities are searched on (`backend/src/vulnerabilities/close-products.ts`). */
export type CloseProduct = {
  name: string;
  editor: string | null;
  catalog_key: string | null;
  cpe_products: string[];
  cve_names: Array<{ vendor: string; product: string }>;
  /** Those known here: at least that many. */
  vulnerabilities: number;
  record: ProductRecord | null;
};

/** The publisher, when it says more than the name does: `Notepad++`, of `Notepad++`, is written once. */
export const editorBeside = (name: string, editor: string | null | undefined): string | null => (editor && editor.trim().toLowerCase() !== name.trim().toLowerCase() ? editor : null);

/** The shortest search the products answer. */
export const PRODUCT_SEARCH_MIN = 2;

export async function searchKnownProducts(params: { q: string; kind?: 'technology' | 'utility'; record?: string; limit?: number }, signal?: AbortSignal): Promise<KnownProductChoice[]> {
  if (params.q.trim().length < PRODUCT_SEARCH_MIN) return [];
  return (await api.get<{ items?: KnownProductChoice[] }>('/technologies/known-products', { params, signal })).data.items ?? [];
}
