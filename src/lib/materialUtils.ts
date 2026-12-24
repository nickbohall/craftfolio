import type { MaterialType, NeedleMaterial, NeedleType, StashStatus, YarnWeight } from '../types/database';

type MaterialLike = {
  brand?: string | null;
  name?: string | null;
  material_type?: string | null;
  color_name?: string | null;
  color_code?: string | null;
  collection?: string | null;
  dye_lot?: string | null;
  fiber_content?: string | null;
  yarn_weight?: string | null;
  needle_type?: string | null;
  needle_material?: string | null;
  needle_size_mm?: number | null;
  needle_size_us?: string | null;
  notes?: string | null;
};

/** The types people choose from. Rows saved as "hook" or "resin" belong with needles and other. */
export const MATERIAL_TYPES: { value: MaterialType; label: string; plural: string }[] = [
  { value: 'yarn', label: 'Yarn', plural: 'Yarn' },
  { value: 'thread/floss', label: 'Thread or floss', plural: 'Thread and floss' },
  { value: 'needle', label: 'Needle or hook', plural: 'Needles and hooks' },
  { value: 'fabric', label: 'Fabric', plural: 'Fabric' },
  { value: 'other', label: 'Something else', plural: 'Everything else' },
];

export const YARN_WEIGHTS: YarnWeight[] = [
  'Lace (0)', 'Fingering (1)', 'Sport (2)', 'DK (3)', 'Worsted (4)', 'Aran (5)', 'Bulky (6)', 'Super Bulky (7)', 'Jumbo (8)',
];

export const NEEDLE_TYPES: { value: NeedleType; label: string }[] = [
  { value: 'straight', label: 'Straight' }, { value: 'circular', label: 'Circular' }, { value: 'DPN', label: 'Double-pointed (DPN)' },
  { value: 'interchangeable', label: 'Interchangeable' }, { value: 'crochet hook', label: 'Crochet hook' },
];

export const NEEDLE_MATERIALS: { value: NeedleMaterial; label: string }[] = [
  { value: 'bamboo', label: 'Bamboo' }, { value: 'metal', label: 'Metal' }, { value: 'wood', label: 'Wood' }, { value: 'plastic', label: 'Plastic' },
];

export const STASH_STATUSES: { value: StashStatus; label: string }[] = [
  { value: 'in_stash', label: 'In stash' }, { value: 'reserved', label: 'Reserved' }, { value: 'used_up', label: 'Used up' },
];

export function typeGroup(type: string | null | undefined): MaterialType {
  if (type === 'hook') return 'needle';
  return MATERIAL_TYPES.find((t) => t.value === type)?.value ?? 'other';
}

/** Splits materials into the sections shown in lists, in a fixed order. */
export function groupByType<T extends { material_type: string | null }>(items: T[]): { type: MaterialType; title: string; data: T[] }[] {
  return MATERIAL_TYPES
    .map(({ value, plural }) => ({ type: value, title: plural, data: items.filter((m) => typeGroup(m.material_type) === value) }))
    .filter((section) => section.data.length > 0);
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const NEEDLE_NAMES: Record<string, string> = {
  straight: 'straight needles', circular: 'circular needle', dpn: 'double-pointed needles', interchangeable: 'interchangeable needles', 'crochet hook': 'crochet hook',
};
const TYPE_NAMES: Record<string, string> = { yarn: 'Yarn', 'thread/floss': 'Floss', fabric: 'Fabric', resin: 'Resin', needle: 'Needle', hook: 'Hook', other: 'Something else' };

const needleKind = (m: MaterialLike) => (m.needle_type ? NEEDLE_NAMES[m.needle_type.toLowerCase()] ?? m.needle_type : '');
const needleSize = (m: MaterialLike) => (m.needle_size_mm ? `${Number(m.needle_size_mm)} mm` : '');

/** "Malabrigo Rios", without saying the brand twice when the name already has it. */
function brandAndName({ brand, name }: MaterialLike): string {
  if (brand && name?.toLowerCase().startsWith(brand.toLowerCase())) return name;
  return [brand, name].filter(Boolean).join(' ');
}

/** What to call a material. Floss goes by its number: "DMC 336". */
export function getMaterialDisplayName(material: MaterialLike): string {
  const group = typeGroup(material.material_type);
  if (group === 'thread/floss' && material.color_code) return `${material.brand || material.name || 'Floss'} ${material.color_code}`;
  const named = brandAndName(material);
  if (named) return named;
  if (group === 'needle') {
    const kind = [material.needle_material, needleKind(material) || TYPE_NAMES[material.material_type!].toLowerCase()].filter(Boolean).join(' ');
    return [capitalize(kind), needleSize(material)].filter(Boolean).join(', ');
  }
  return TYPE_NAMES[material.material_type ?? ''] ?? 'Material';
}

/** The quiet second line: the colour, or whatever else tells two rows apart. It never repeats the name. */
export function getMaterialDetail(m: MaterialLike): string {
  const group = typeGroup(m.material_type);
  let parts: (string | null | undefined)[];
  if (group === 'needle') parts = [...(m.brand || m.name ? [needleKind(m), needleSize(m)] : []), m.needle_size_us];
  else if (group === 'thread/floss' && m.color_code) parts = [m.color_name, m.brand && m.name];
  else parts = [m.color_name, m.color_code];
  const detail = parts.filter(Boolean).join(', ');
  if (detail || group === 'needle') return detail;
  return m.yarn_weight || m.fiber_content || m.collection || (m.dye_lot ? `Dye lot ${m.dye_lot}` : '') || (m.notes ?? '').trim().split('\n')[0].slice(0, 60);
}

/** One phrase that says exactly which material: "DMC 336, Navy", "Malabrigo Rios, Teal Feather". For messages and screen readers. */
export function materialLabel(m: MaterialLike): string {
  return [getMaterialDisplayName(m), getMaterialDetail(m)].filter(Boolean).join(', ');
}

/** Every word typed must appear somewhere in the material, so "dmc 321" finds DMC 321. */
export function matchesSearch(m: MaterialLike, query: string): boolean {
  const type = MATERIAL_TYPES.find((t) => t.value === typeGroup(m.material_type))?.plural;
  const text = [
    materialLabel(m), type, m.brand, m.name, m.color_name, m.color_code, m.collection, m.dye_lot, m.notes, m.fiber_content, m.yarn_weight, m.needle_type, m.needle_size_us,
    m.needle_size_mm && `${m.needle_size_mm}mm`,
  ].filter(Boolean).join(' ').toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

export type ScanResult = {
  brand: string | null; name: string | null; color_name: string | null; color_code: string | null; material_type: MaterialType | null;
  fiber_content: string | null; yarn_weight: YarnWeight | null; needle_size_mm: number | null; needle_size_us: string | null;
};

/** Text from a label reading, which may arrive as a number, a list, or something unusable. */
function scanText(v: unknown): string | null {
  if (Array.isArray(v)) return v.map(scanText).filter(Boolean).join(', ').slice(0, 200) || null;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return typeof v === 'string' ? v.trim().slice(0, 200) || null : null;
}

/** The scanner's answer with every field in the shape the form expects. Mirrors the scan-material-label function. */
export function normalizeScan(raw: unknown): ScanResult {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const type = scanText(r.material_type)?.toLowerCase();
  const weight = scanText(r.yarn_weight)?.toLowerCase();
  const size = scanText(r.needle_size_mm)?.match(/^(\d{1,3}(?:[.,]\d+)?)\s*(?:mm)?$/i);
  return {
    brand: scanText(r.brand),
    name: scanText(r.name),
    color_name: scanText(r.color_name),
    color_code: scanText(r.color_code),
    material_type: type === 'hook' ? 'needle' : type === 'resin' ? 'other' : MATERIAL_TYPES.find((t) => t.value === type)?.value ?? null,
    fiber_content: scanText(r.fiber_content),
    yarn_weight: YARN_WEIGHTS.find((w) => w.toLowerCase() === weight || w.toLowerCase().replace(/ \(\d\)$/, '') === weight) ?? null,
    needle_size_mm: size ? Number(size[1].replace(',', '.')) : null,
    needle_size_us: scanText(r.needle_size_us),
  };
}
