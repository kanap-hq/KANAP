/** A folder of a knowledge library, as the tree endpoint sends it. */
export type FolderNode = {
  id: string;
  name: string;
  system_key?: string | null;
  children?: FolderNode[];
};

/** One folder of that tree, taken out of it: the `depth` is how far under the libraries' roots it sits. */
export type FlatFolder = {
  id: string;
  name: string;
  depth: number;
};

/**
 * The tree as a flat list, in the order the tree shows it: a folder, then the ones under it.
 * Both move dialogs offer their choice from this list.
 */
export function flattenFolders(nodes: FolderNode[], depth = 0): FlatFolder[] {
  const out: FlatFolder[] = [];
  nodes.forEach((node) => {
    out.push({ id: node.id, name: node.name, depth });
    if (Array.isArray(node.children) && node.children.length > 0) {
      out.push(...flattenFolders(node.children, depth + 1));
    }
  });
  return out;
}
/** The folders from the library's root down to `folderId`, itself last; none when the tree does not hold it. */
export function folderPath(nodes: FolderNode[], folderId: string | null): FolderNode[] {
  for (const node of nodes) {
    if (node.id === folderId) return [node];
    const below = folderPath(node.children ?? [], folderId);
    if (below.length > 0) return [node, ...below];
  }
  return [];
}
