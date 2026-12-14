export const distributeEvenly = (userIds: string[], totalPct: number): Record<string, number> => {
  if (userIds.length === 0) return {};
  const base = Math.floor(totalPct / userIds.length);
  const remainder = totalPct - base * userIds.length;
  return Object.fromEntries(userIds.map((id, index) => [id, base + (index < remainder ? 1 : 0)]));
};

export const distributeByCurrentWeights = (
  userIds: string[],
  totalPct: number,
  weights: Record<string, number>,
): Record<string, number> => {
  if (userIds.length === 0) return {};
  const weightTotal = userIds.reduce((sum, id) => sum + Math.max(0, weights[id] || 0), 0);
  if (weightTotal <= 0) return distributeEvenly(userIds, totalPct);

  const rows = userIds.map((id) => {
    const exact = (Math.max(0, weights[id] || 0) / weightTotal) * totalPct;
    return {
      id,
      value: Math.floor(exact),
      remainder: exact - Math.floor(exact),
    };
  });
  let remainder = totalPct - rows.reduce((sum, row) => sum + row.value, 0);
  rows
    .sort((a, b) => b.remainder - a.remainder || a.id.localeCompare(b.id))
    .forEach((row) => {
      if (remainder <= 0) return;
      row.value += 1;
      remainder -= 1;
    });
  return Object.fromEntries(rows.map((row) => [row.id, row.value]));
};
