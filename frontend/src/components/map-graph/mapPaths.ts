/**
 * A route a map draws whole: an interface instance from its source to its target, a connection from one end to the
 * other. `ends` are the nodes that count a step; the others only relay (a middleware, a router).
 */
export type MapPath = { nodes: string[]; ends: ReadonlySet<string> };

/**
 * What stands within `limit` steps of `roots`, along whole paths. A root opens every path through it, any other node
 * only the paths it ends: a relay leads nowhere else, so two routes through the same relay are not neighbours. A step
 * to an end costs one, a step to a relay nothing. A path is within reach when all of its nodes are.
 */
export function pathsWithinDepth(paths: ReadonlyMap<string, MapPath>, roots: readonly string[], limit: number): { nodes: Set<string>; paths: Set<string> } {
  const through = new Map<string, string[]>();
  for (const [key, path] of paths) for (const id of new Set(path.nodes)) through.set(id, [...(through.get(id) ?? []), key]);
  const rootIds = new Set(roots);
  const depth = new Map<string, number>([...rootIds].map((id) => [id, 0]));
  const queue = [...rootIds];
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const key of through.get(id) ?? []) {
      const { nodes, ends } = paths.get(key)!;
      if (!rootIds.has(id) && !ends.has(id)) continue;
      for (const other of nodes) {
        const next = depth.get(id)! + (ends.has(other) ? 1 : 0);
        if (other === id || next > limit || (depth.has(other) && depth.get(other)! <= next)) continue;
        depth.set(other, next);
        if (ends.has(other)) queue.push(other);
      }
    }
  }
  const whole = [...paths].filter(([, path]) => path.nodes.every((id) => depth.has(id)));
  return { nodes: new Set([...rootIds, ...whole.flatMap(([, path]) => path.nodes)]), paths: new Set(whole.map(([key]) => key)) };
}
