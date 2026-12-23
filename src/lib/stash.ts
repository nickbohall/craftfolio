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

/** `short` is how much of the new amount the stash couldn't cover, in the stash unit. */
export type StashResult = { quantity_in_stash: number | null; stash_status: string; short: number };

/** How much a project took out of the stash. Rows from app v1.0.0 don't say, so use the typed amount unless the stash ran out. */
export function takenFromStash(link: { quantity_used: string | null; stash_deducted: number | null }, m: StashItem): number {
  if (!isCounted(m)) return 0;
  if (link.stash_deducted != null) return link.stash_deducted;
  const { amount, unit } = parseQuantity(link.quantity_used);
  return m.quantity_in_stash && amount ? toStashUnit(amount, unit, m) ?? 0 : 0;
}

/** Reads a saved amount: "2", ".5", "150 grams", and older free text like "2 skeins". `amount` is null if it isn't a number. */
export function parseQuantity(text: string | null): { amount: number | null; unit: UsageUnit } {
  const match = (text ?? '').trim().match(/^(\d+\.?\d*|\.\d+)\s*(gram|yard|skein|card|piece)?s?$/i);
  if (!match) return { amount: null, unit: 'skeins' };
  const unit = match[2]?.toLowerCase();
  return { amount: Number(match[1]), unit: unit === 'gram' ? 'grams' : unit === 'yard' ? 'yards' : 'skeins' };
}

/**
 * Add a material to a project, taking the amount out of the stash. `linkId` is a random id made on the phone:
 * trying again with the same one after a lost reply does nothing more.
 */
export async function addMaterialToProject(linkId: string, projectId: string, materialId: string, quantity: string | null): Promise<void> {
  const { error } = await supabase.rpc('use_material', { p_project: projectId, p_material: materialId, p_quantity: quantity as string, p_link: linkId });
  if (error) throw error;
}

let tidying: Promise<unknown> = Promise.resolve();
/** Runs a clean-up nobody waits for. Screens call `tidied()` before loading, so they don't show what is being removed. */
export function tidy(work: Promise<unknown>) { tidying = Promise.allSettled([tidying, work]); }
/** Resolves when clean-ups are done, or after a few seconds without a connection. */
export const tidied = () => Promise.race([tidying, new Promise((resolve) => setTimeout(resolve, 3000))]);

/** Change the amount a project used. Saving the same amount again changes nothing. Returns the material's new stash count. */
export async function setMaterialUse(linkId: string, quantity: string | null): Promise<StashResult> {
  const { data, error } = await supabase.rpc('set_material_use', { p_link: linkId, p_quantity: quantity as string });
  if (error) throw error;
  return (data as StashResult[])[0];
}

export async function removeMaterialUse(linkId: string, returnToStash: boolean): Promise<void> {
  const { error } = await supabase.rpc('remove_material_use', { p_link: linkId, p_return: returnToStash });
  if (error) throw error;
}

/** Delete a project, putting the materials it used back in the stash if asked. Deleting it twice is fine. */
export async function deleteProject(projectId: string, returnToStash: boolean): Promise<void> {
  const { error } = await supabase.rpc('delete_project', { p_project: projectId, p_return: returnToStash });
  if (error) throw error;
}
