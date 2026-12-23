import { supabase } from './supabase';
import { isNeedleType } from './validation';
import type { MaterialType } from './validation';

// Stash counts only ever change through these database functions (migration 00010), never by
// arithmetic on the phone, so they stay right even if the screen's copy is out of date.

type StashItem = {
  material_type: string | null; quantity_in_stash: number | null;
  weight_per_skein_grams?: number | null; yardage_per_skein?: number | null;
};
export type UsageUnit = 'skeins' | 'grams' | 'yards';

export const roundAmount = (n: number) => Math.round(n * 100) / 100;

/** "2.5 skeins", "1 skein", "3 cards". */
export function formatAmount(n: number, unit: string | null): string {
  const amount = roundAmount(n);
  if (!unit) return String(amount);
  return `${amount} ${amount === 1 ? unit.replace(/s$/, '') : unit}`;
}

/** The text saved as quantity_used. Grams and yards of yarn carry their unit; everything else is in the stash unit. */
export function quantityText(amount: number | null, unit: UsageUnit, type: string | null): string | null {
  if (amount == null) return null;
  return type === 'yarn' && unit !== 'skeins' ? `${amount} ${unit}` : String(amount);
}

/** The amount in the stash unit, or null if this yarn has no weight or yardage per skein to convert with. */
export function toStashUnit(amount: number, unit: UsageUnit, m: StashItem): number | null {
  if (m.material_type !== 'yarn' || unit === 'skeins') return roundAmount(amount);
  const per = unit === 'grams' ? m.weight_per_skein_grams : m.yardage_per_skein;
  return per ? roundAmount(amount / per) : null;
}

export const isCounted = (m: StashItem) => m.quantity_in_stash != null && !isNeedleType(m.material_type as MaterialType);

export type StashResult = { quantity_in_stash: number | null; stash_status: string };

/** Add a material to a project, taking the amount out of the stash. Returns the link's id. */
export async function addMaterialToProject(projectId: string, materialId: string, quantity: string | null): Promise<string> {
  const { data, error } = await supabase.rpc('use_material', { p_project: projectId, p_material: materialId, p_quantity: quantity as string });
  if (error) throw error;
  return data as string;
}

/** Change the amount a project used. Returns the material's new stash count. */
export async function setMaterialUse(linkId: string, quantity: string | null): Promise<StashResult> {
  const { data, error } = await supabase.rpc('set_material_use', { p_link: linkId, p_quantity: quantity as string });
  if (error) throw error;
  return (data as StashResult[])[0];
}

export async function removeMaterialUse(linkId: string, returnToStash: boolean): Promise<void> {
  const { error } = await supabase.rpc('remove_material_use', { p_link: linkId, p_return: returnToStash });
  if (error) throw error;
}
