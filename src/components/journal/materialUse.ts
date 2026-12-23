import { getMaterialDetail, getMaterialDisplayName, typeGroup } from '../../lib/materialUtils';
import { formatAmount, parseQuantity } from '../../lib/stash';
import type { UsageUnit } from '../../lib/stash';
import type { Database } from '../../types/database';
import { getDefaultStashUnit } from '../../lib/validation';
import type { MaterialType } from '../../lib/validation';

export type Material = Database['public']['Tables']['materials']['Row'];

/** A material on a project, as loaded with it. */
export type ProjectMaterial = { id: string; quantity_used: string | null; stash_deducted: number | null; materials: Material };

/** What a project page calls a material. Floss goes by its number: "DMC 336, Navy". */
export function materialWords(m: Material): { name: string; detail: string; full: string } {
  let name = getMaterialDisplayName(m);
  let detail = getMaterialDetail(m);
  if (typeGroup(m.material_type) === 'thread/floss' && m.color_code) {
    const number = [m.brand, m.color_code].filter(Boolean).join(' ');
    name = [number, m.color_name].filter(Boolean).join(', ');
    detail = m.name ?? '';
  }
  return { name, detail, full: [name, detail].filter(Boolean).join(', ') };
}

export const stashUnit = (m: Material) => m.stash_unit ?? getDefaultStashUnit(m.material_type as MaterialType);

/** The saved amount for the editor. `amount` is null when it is empty or can't be read as a number of this material. */
export function readUse(pm: ProjectMaterial): { amount: number | null; unit: UsageUnit } {
  const { amount, unit } = parseQuantity(pm.quantity_used);
  if (pm.materials.material_type === 'yarn') return { amount, unit };
  // Saved while it was still yarn: 150 grams isn't 150 of anything else.
  return { amount: unit === 'grams' ? null : amount, unit: 'skeins' };
}

/** "1 skein", "150 grams", or the old text as it was typed. Null when nothing was saved. */
export function usedText(pm: ProjectMaterial): string | null {
  const text = pm.quantity_used?.trim();
  if (!text) return null;
  const { amount } = parseQuantity(text);
  if (amount == null) return text;
  const typed = text.match(/[a-z]+/i)?.[0].toLowerCase();
  return formatAmount(amount, typed ? `${typed.replace(/s$/, '')}s` : stashUnit(pm.materials));
}
