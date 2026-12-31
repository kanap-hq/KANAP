import * as assert from 'node:assert/strict';
import { parentChains } from '../parent-chains';

// The depth of each node of a tree and the nodes in a loop, each node read once.

const of = (parents: Record<string, string | null>) => parentChains(Object.keys(parents), (node) => parents[node]);

{
  const { depth, loops } = of({ leaf: 'middle', middle: 'top', top: null, other: 'top', orphan: 'unknown' });
  assert.deepEqual([...depth].sort(), [['leaf', 2], ['middle', 1], ['orphan', 1], ['other', 1], ['top', 0], ['unknown', 0]]);
  assert.equal(loops.size, 0);
}
{
  // Only the nodes of the loop are their own ancestor: not the one that hangs under it.
  const { loops } = of({ under: 'a', a: 'b', b: 'c', c: 'a', alone: 'alone', free: null });
  assert.deepEqual([...loops].sort(), ['a', 'alone', 'b', 'c']);
}
{
  const size = 20_000;
  const started = performance.now();
  const { depth, loops } = parentChains(Array.from({ length: size }, (_, index) => `n${index}`), (node) => {
    const index = Number(node.slice(1));
    return index === 0 ? null : `n${index - 1}`;
  });
  const elapsed = performance.now() - started;
  assert.equal(depth.get(`n${size - 1}`), size - 1);
  assert.equal(loops.size, 0);
  assert.ok(elapsed < 1500, `a chain of ${size} nodes took ${Math.round(elapsed)} ms`);
}
console.log('parent-chains.spec: ok');
