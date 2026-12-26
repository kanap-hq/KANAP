/**
 * Where the knowledge list stands, the one row chosen in the tree: every library (`library` null), a
 * library with all its folders (`folder` null), its unfiled documents, or a folder with all it holds.
 */
export type KnowledgePlace = {
  /** The library's slug. */
  library: string | null;
  folder: string | null;
};

/** The library that files what the records manage: nothing is moved into it by hand. */
export const MANAGED_DOCS_LIBRARY_SLUG = 'managed-docs';

export const UNFILED = 'unfiled';
export const EVERY_LIBRARY: KnowledgePlace = { library: null, folder: null };

/** Says that the place of the address was chosen during the search. Without it, a search covers every library. */
export const CHOSEN_IN_SEARCH = 'searchPlace';

export function samePlace(a: KnowledgePlace, b: KnowledgePlace): boolean {
  return a.library === b.library && a.folder === b.folder;
}

/** The place an address opens; every library for an address that names none, the first one for a library the person cannot read. */
export function readPlace(params: URLSearchParams, libraries: ReadonlyArray<{ slug: string }>): KnowledgePlace {
  const everywhere = params.get('allLibraries') === '1' || (!!params.get('q') && params.get(CHOSEN_IN_SEARCH) !== '1');
  if (everywhere || !libraries.length) return EVERY_LIBRARY;
  const asked = params.get('library');
  // A folder alone is read in the first library, the one its tree opens.
  if (!asked && !params.get('folder_id')) return EVERY_LIBRARY;
  if (asked && !libraries.some((library) => library.slug === asked)) return { library: libraries[0].slug, folder: null };
  return { library: asked || libraries[0].slug, folder: params.get('folder_id') || null };
}

/** What the address holds for a place. The library open in the tree stays in it beside "every library". */
export function placeAddress(place: KnowledgePlace): Record<string, string | null> {
  return {
    ...(place.library ? { library: place.library } : {}),
    folder_id: place.folder,
    allLibraries: place.library ? '0' : '1',
  };
}
