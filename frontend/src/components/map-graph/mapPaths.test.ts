import { describe, expect, it } from 'vitest';
import { pathsWithinDepth, type MapPath } from './mapPaths';

/** `a > fw > b`: the first and the last node are the ends, the others relay. */
const path = (text: string): MapPath => {
  const nodes = text.split(' > ');
  return { nodes, ends: new Set([nodes[0], nodes[nodes.length - 1]]) };
};
const PATHS = new Map([['one', path('a > fw > b')], ['two', path('c > fw > d')], ['three', path('b > e')], ['four', path('e > fw > f')]]);
const within = (roots: string[], limit: number) => {
  const shown = pathsWithinDepth(PATHS, roots, limit);
  return { nodes: [...shown.nodes].sort().join(' '), paths: [...shown.paths].join(' ') };
};

describe('pathsWithinDepth', () => {
  it('takes whole paths: a relay costs no step and leads to no other path', () => {
    expect(within(['a'], 1)).toEqual({ nodes: 'a b fw', paths: 'one' });
    expect(within(['a'], 2)).toEqual({ nodes: 'a b e fw', paths: 'one three' });
    expect(within(['a'], 3)).toEqual({ nodes: 'a b e f fw', paths: 'one three four' });
  });

  it('opens every path through a relay chosen as a start', () => {
    expect(within(['fw'], 1)).toEqual({ nodes: 'a b c d e f fw', paths: 'one two three four' });
  });

  it('keeps a start alone, and the paths between starts, at depth 0', () => {
    expect(within(['a'], 0)).toEqual({ nodes: 'a', paths: '' });
    expect(within(['b', 'e'], 0)).toEqual({ nodes: 'b e', paths: 'three' });
    expect(within(['lone'], 2)).toEqual({ nodes: 'lone', paths: '' });
  });
});
