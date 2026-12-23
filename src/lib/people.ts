/** "Mom", "mom" and " Mom " are the same person, and so are O'Brien and O’Brien. José and Jose are not. */
export const personKey = (name: string | null | undefined) => (name ?? '').normalize('NFC').replace(/[‘’]/g, "'").trim().replace(/\s+/g, ' ').toLocaleLowerCase();

export type Person = { key: string; name: string; count: number };

/** Everyone in these "made for" values, most gifts first, each under the spelling used most. */
export function listPeople(names: (string | null | undefined)[]): Person[] {
  const spellings = new Map<string, Map<string, number>>();
  for (const raw of names) {
    const key = personKey(raw);
    if (!key) continue;
    const name = raw!.trim().replace(/\s+/g, ' ');
    const seen = spellings.get(key) ?? new Map<string, number>();
    spellings.set(key, seen.set(name, (seen.get(name) ?? 0) + 1));
  }
  return [...spellings].map(([key, seen]) => ({
    key,
    name: [...seen].sort((a, b) => b[1] - a[1])[0][0],
    count: [...seen.values()].reduce((sum, n) => sum + n, 0),
  })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
