import { describe, expect, it } from 'vitest';
import { flattenFolders, folderPath, type FolderNode } from './folderTree';

// The two move dialogs list the folders of a library as a flat choice: a folder and the ones under
// it, in the order the tree shows them, each with the depth it sits at. The move dialog and the
// folder move dialog read the same tree and must offer the same list.

const node = (id: string, name: string, children?: FolderNode[]): FolderNode =>
  children === undefined ? { id, name } : { id, name, children };

describe('flattenFolders', () => {
  it('returns nothing for an empty tree', () => {
    expect(flattenFolders([])).toEqual([]);
  });

  it('gives a folder its own depth, then the ones under it, one level deeper', () => {
    expect(flattenFolders([node('a', 'Cave', [node('b', 'Affinage'), node('c', 'Stock')]), node('d', 'Accueil')])).toEqual([
      { id: 'a', name: 'Cave', depth: 0 },
      { id: 'b', name: 'Affinage', depth: 1 },
      { id: 'c', name: 'Stock', depth: 1 },
      { id: 'd', name: 'Accueil', depth: 0 },
    ]);
  });

  it('carries the depth down through three levels', () => {
    expect(flattenFolders([node('r', 'Racine', [node('s', 'Sous', [node('t', 'Plus bas')])])]).map((f) => f.depth)).toEqual([
      0, 1, 2,
    ]);
  });

  it('treats a folder with no children as a leaf', () => {
    expect(flattenFolders([node('x', 'Seule')])).toEqual([{ id: 'x', name: 'Seule', depth: 0 }]);
    expect(flattenFolders([node('y', 'Vide', [])])).toEqual([{ id: 'y', name: 'Vide', depth: 0 }]);
  });
});

describe('folderPath', () => {
  const tree = [node('a', 'Cave', [node('b', 'Affinage', [node('c', 'Capteurs')])]), node('d', 'Accueil')];

  it('goes from the root of the library down to the folder, itself last', () => {
    expect(folderPath(tree, 'c').map((folder) => folder.id)).toEqual(['a', 'b', 'c']);
    expect(folderPath(tree, 'd').map((folder) => folder.id)).toEqual(['d']);
  });

  it('is empty for no folder and for one the tree does not hold', () => {
    expect(folderPath(tree, null)).toEqual([]);
    expect(folderPath(tree, 'z')).toEqual([]);
  });
});
