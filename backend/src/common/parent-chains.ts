/**
 * The chains of parents of a tree given by each node's parent, every node read once: a file of
 * thousands of nodes one under the other is not walked up again for each of them.
 * - `depth`: how many parents stand above each node (a parent the tree does not hold counts, and ends
 *   the chain); of no use for a node in a loop or under one;
 * - `loops`: the nodes that are their own ancestor.
 */
export function parentChains(
  nodes: Iterable<string>,
  parentOf: (node: string) => string | null | undefined,
): { depth: Map<string, number>; loops: Set<string> } {
  const depth = new Map<string, number>();
  const loops = new Set<string>();
  for (const node of nodes) {
    const path: string[] = [];
    const position = new Map<string, number>();
    let current: string | null = node;
    while (current && !depth.has(current) && !position.has(current)) {
      position.set(current, path.length);
      path.push(current);
      current = parentOf(current) || null;
    }
    const loop = current ? position.get(current) : undefined;
    if (loop !== undefined) for (const each of path.slice(loop)) loops.add(each);
    let above = current ? depth.get(current) ?? -1 : -1;
    for (const each of path.reverse()) depth.set(each, (above += 1));
  }
  return { depth, loops };
}
