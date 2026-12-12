// Insert after existing ties to match a stable descending sort.
export function insertTopRow<T>(rows: T[], row: T, limit: number, score: (row: T) => number) {
  const value = score(row);
  if (rows.length === limit && value <= score(rows[limit - 1])) return;
  let slot = rows.length;
  while (slot > 0 && score(rows[slot - 1]) < value) slot--;
  rows.splice(slot, 0, row);
  if (rows.length > limit) rows.pop();
}
