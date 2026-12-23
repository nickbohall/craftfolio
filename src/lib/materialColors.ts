import { Colors } from '../constants/colors';

// Consistent color map for material type badges across the app
export const MATERIAL_TYPE_COLORS: Record<string, { bg: string; text: string }> = {
  yarn:            { bg: '#E3F0FF', text: '#2A62B0' },  // blue
  'thread/floss':  { bg: '#FCEEF1', text: '#A83F60' },  // rose
  needle:          { bg: '#FEF3E2', text: '#94502F' },  // warm orange
  fabric:          { bg: '#E8F5E9', text: '#35703F' },  // green
  other:           { bg: '#F3EDF7', text: '#66558A' },  // purple
};

export function getMaterialBadgeColors(materialType: string | null): { bg: string; text: string } {
  if (!materialType) return { bg: Colors.surfaceElevated, text: Colors.textSecondary };
  return MATERIAL_TYPE_COLORS[materialType] ?? { bg: Colors.surfaceElevated, text: Colors.textSecondary };
}

/** Everyday colour words. In "navy blue" or "olive green" the particular word says more than the basic one. */
const BASIC: Record<string, string> = {
  red: '#B5333A', orange: '#DD7A35', yellow: '#EFCB4F', green: '#4F8A57', blue: '#3F6FAE', purple: '#76529B', pink: '#E79BB4',
  brown: '#7D5740', black: '#2B2628', white: '#FFFFFF', gray: '#8F8C8E', grey: '#8F8C8E',
};
const PARTICULAR: Record<string, string> = {
  navy: '#2F3E6B', indigo: '#3D3F78', denim: '#4F6C92', cobalt: '#2B55A5', turquoise: '#3FB0AE', aqua: '#7CCBC8', teal: '#2E7F86',
  mint: '#A9D9BF', sage: '#9DAF8E', olive: '#7B7A3E', forest: '#2F5B43', emerald: '#1F7F5C', lime: '#A9C74A', moss: '#6E7D45',
  mustard: '#CF9F33', gold: '#C99B3F', golden: '#D9A93F', lemon: '#F4DE72', peach: '#F4B995', apricot: '#EDAA72', coral: '#E8796A',
  salmon: '#EC9583', rust: '#A8502F', terracotta: '#BF6A4A', copper: '#B06F48', burgundy: '#6E2436', maroon: '#6B262C', wine: '#702C41',
  crimson: '#A31F34', scarlet: '#C62B2B', ruby: '#9C2140', rose: '#D27F92', blush: '#EFC5C2', magenta: '#B23A7F', fuchsia: '#C13C85',
  plum: '#6A3F66', mauve: '#A98199', lilac: '#C5AEDB', lavender: '#C3B1E1', violet: '#6F55A3', tan: '#CDAB82', beige: '#E3D3B8',
  camel: '#BE9560', khaki: '#AFA073', taupe: '#93837A', chocolate: '#573A2C', cream: '#F7EDD5', ecru: '#F1E6CE', ivory: '#FAF3E0',
  charcoal: '#48464B', silver: '#C3C6CB',
};
const MIXED = /\b(rainbow|variegated|multi\w*|ombre|ombré|stripes?|striped)\b/;

/** A mix of two #RRGGBB colours; `amount` is how much of the second. */
export function mixColors(from: string, to: string, amount: number): string {
  const part = (i: number) => Math.round(parseInt(from.slice(i, i + 2), 16) * (1 - amount) + parseInt(to.slice(i, i + 2), 16) * amount);
  return `#${[1, 3, 5].map((i) => part(i).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** The colour a name plainly says ("Christmas Red", "dark teal"), or null. Never a guess from a number or a fancy name. */
export function colorFromName(name: string | null | undefined): string | null {
  const text = (name ?? '').toLowerCase().replace(/\boff[- ]?white\b/g, 'cream');
  if (MIXED.test(text)) return null;
  const words: string[] = text.match(/\p{L}+/gu) ?? [];
  const known = [...new Set(words.filter((w) => Object.hasOwn(BASIC, w) || Object.hasOwn(PARTICULAR, w)))];
  // "Red/white" and "black and gold" are two colours, so one swatch would be wrong.
  if (known.length === 0 || (known.length > 1 && /[/&+,]|\b(and|with)\b/.test(text))) return null;
  const word = known.filter((w) => Object.hasOwn(PARTICULAR, w)).pop() ?? known[known.length - 1];
  const color = PARTICULAR[word] ?? BASIC[word];
  if (words.includes('dark') || words.includes('deep')) return mixColors(color, '#1E1518', 0.28);
  if (words.includes('light') || words.includes('pale') || words.includes('baby')) return mixColors(color, '#FFFFFF', 0.45);
  return color;
}
