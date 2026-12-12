export function formatUnreadBadge(count: number, hasMore: boolean): string | null {
  if (hasMore || count > 50) return "50+";
  return count > 0 ? String(count) : null;
}
