// What Settings → Plugins and Settings → Appearance share about the community's catalogue:
// matching an entry against the search, and saying when the index was read.

/** Whether an entry matches a search: every word of the query somewhere in its words (any case). */
export function matchesQuery(words: (string | undefined)[], query: string): boolean {
  const hay = words.filter(Boolean).join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
}

/** "2 h ago": when the index was read, short. */
export function ago(t: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
