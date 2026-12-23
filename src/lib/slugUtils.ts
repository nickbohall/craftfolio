/**
 * The last part of a portfolio address. Accents are dropped ("Zoë" -> "zoe"); a name with no Latin
 * letters or digits becomes "crafter". The random ending makes clashes, and guessing, unlikely.
 */
export function generateSlug(name: string): string {
  const base = name
    .normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30).replace(/^-+|-+$/g, '');
  const suffix = Array.from({ length: 8 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
  return `${base || 'crafter'}-${suffix}`;
}
