import { parseAmount } from '../../lib/forms';
import { typeGroup } from '../../lib/materialUtils';
import type { ScanResult } from '../../lib/materialUtils';
import { roundAmount } from '../../lib/stash';
import { getDefaultStashUnit, isNeedleType } from '../../lib/validation';
import type { Database, MaterialType, StashStatus } from '../../types/database';

export type MaterialRecord = Database['public']['Tables']['materials']['Row'];

export type FieldKey =
  | 'brand' | 'name' | 'collection' | 'color_name' | 'color_code' | 'dye_lot' | 'fiber_content' | 'yarn_weight' | 'yardage_per_skein'
  | 'weight_per_skein_grams' | 'needle_type' | 'needle_size_mm' | 'needle_size_us' | 'needle_material' | 'cable_length_inches' | 'notes';

/** What is on the form. Every field is text; '' means empty. */
export type MaterialForm = Record<FieldKey, string> & {
  material_type: MaterialType | null; inStash: boolean; amount: string; unit: string | null; status: StashStatus;
};
export type FormErrors = Partial<Record<FieldKey | 'amount', string>>;

const ALL_FIELDS: FieldKey[] = [
  'brand', 'name', 'collection', 'color_name', 'color_code', 'dye_lot', 'fiber_content', 'yarn_weight', 'yardage_per_skein',
  'weight_per_skein_grams', 'needle_type', 'needle_size_mm', 'needle_size_us', 'needle_material', 'cable_length_inches', 'notes',
];
export const NUMBER_FIELDS: FieldKey[] = ['yardage_per_skein', 'weight_per_skein_grams', 'needle_size_mm', 'cable_length_inches'];

/** Which fields each type shows: the essentials, then those behind "More details". */
const LAYOUT: Record<string, { main: FieldKey[]; more: FieldKey[] }> = {
  yarn: {
    main: ['brand', 'name', 'color_name', 'color_code', 'yarn_weight'],
    more: ['dye_lot', 'fiber_content', 'yardage_per_skein', 'weight_per_skein_grams'],
  },
  'thread/floss': { main: ['brand', 'color_name', 'color_code'], more: ['name', 'collection', 'dye_lot', 'fiber_content', 'notes'] },
  needle: { main: ['needle_type', 'needle_size_mm', 'needle_size_us', 'cable_length_inches', 'needle_material'], more: ['brand'] },
  fabric: { main: ['brand', 'color_name'], more: ['fiber_content', 'notes'] },
  other: { main: ['brand', 'color_name', 'notes'], more: [] },
};

export function formFields(form: MaterialForm): { main: FieldKey[]; more: FieldKey[] } {
  if (!form.material_type) return { main: [], more: [] };
  const { main, more } = LAYOUT[typeGroup(form.material_type)];
  return { main: main.filter((k) => k !== 'cable_length_inches' || form.needle_type === 'circular'), more };
}

export function blankForm(inStash: boolean): MaterialForm {
  const fields = Object.fromEntries(ALL_FIELDS.map((k) => [k, ''])) as Record<FieldKey, string>;
  return { ...fields, material_type: null, inStash, amount: '', unit: null, status: 'in_stash' };
}

export function formFromRecord(m: MaterialRecord): MaterialForm {
  const fields = Object.fromEntries(ALL_FIELDS.map((k) => [k, m[k] == null ? '' : String(m[k])])) as Record<FieldKey, string>;
  const type = m.material_type as MaterialType | null;
  const counted = m.quantity_in_stash != null && !isNeedleType(type);
  return {
    ...fields, material_type: type, inStash: m.quantity_in_stash != null, status: m.stash_status,
    amount: counted ? String(roundAmount(m.quantity_in_stash!)) : '', unit: m.stash_unit,
  };
}

/** Units belong to the type, so a new type gets its own; going back to the saved type gets the saved unit. */
export function withType(form: MaterialForm, type: MaterialType, saved?: MaterialForm | null): MaterialForm {
  if (form.material_type && typeGroup(form.material_type) === type) return form;
  if (saved?.material_type && typeGroup(saved.material_type) === type) return { ...form, material_type: saved.material_type, unit: saved.unit };
  return { ...form, material_type: type, unit: getDefaultStashUnit(type) };
}

export function withScan(form: MaterialForm, scan: ScanResult, saved?: MaterialForm | null): MaterialForm {
  const next = { ...(scan.material_type ? withType(form, scan.material_type, saved) : form) };
  for (const key of ['brand', 'color_name', 'color_code', 'fiber_content', 'yarn_weight'] as const) if (scan[key]) next[key] = scan[key]!;
  // Yarn labels suggest a needle size; that isn't a fact about the yarn.
  if (isNeedleType(next.material_type)) {
    if (scan.needle_size_mm) next.needle_size_mm = String(scan.needle_size_mm);
    if (scan.needle_size_us) next.needle_size_us = scan.needle_size_us;
  }
  return next;
}

/** An amount of 0 and "used up" always go together. */
export function withAmount(form: MaterialForm, amount: string): MaterialForm {
  const n = parseAmount(amount);
  const status = n === 0 ? 'used_up' : n && form.status === 'used_up' ? 'in_stash' : form.status;
  return { ...form, amount, status };
}
export function withStatus(form: MaterialForm, status: StashStatus): MaterialForm {
  if (isNeedleType(form.material_type)) return { ...form, status };
  if (status === 'used_up') return { ...form, status, amount: '0' };
  return { ...form, status, amount: parseAmount(form.amount) === 0 ? '' : form.amount };
}

export const NUMBER_ERROR = 'Enter a number, like 2 or 2.5.';

/**
 * Checks the form and turns it into database columns. When editing (`saved`), stash columns are included only if
 * they were changed, so saving a new colour can never disturb a count.
 */
export function buildMaterial(form: MaterialForm, saved: MaterialForm | null): { errors: FormErrors; values: Record<string, unknown> } {
  const errors: FormErrors = {};
  const values: Record<string, unknown> = { material_type: form.material_type };
  const { main, more } = formFields(form);
  const visible = [...main, ...more];
  const typeChanged = !saved || typeGroup(saved.material_type) !== typeGroup(form.material_type);
  for (const key of ALL_FIELDS) {
    const text = form[key].trim();
    if (!visible.includes(key)) {
      // Hidden fields are cleared when they belonged to another type, and otherwise left as they are.
      if (typeChanged || key === 'cable_length_inches') values[key] = null;
    } else if (NUMBER_FIELDS.includes(key)) {
      if (saved && form[key] === saved[key]) continue;
      const n = parseAmount(text);
      if (n === undefined) errors[key] = NUMBER_ERROR;
      values[key] = n;
    } else {
      values[key] = text || null;
    }
  }

  const counted = !isNeedleType(form.material_type);
  if (!form.inStash) {
    if (!saved || saved.inStash) Object.assign(values, { quantity_in_stash: null, stash_unit: null, stash_status: 'in_stash' });
    return { errors, values };
  }
  const joining = !saved?.inStash;
  if (counted && (joining || form.amount !== saved.amount || !form.amount)) {
    const n = parseAmount(form.amount);
    if (n === undefined) errors.amount = NUMBER_ERROR;
    else if (n === null || (n === 0 && !saved)) errors.amount = 'Enter how much you have.';
    else values.quantity_in_stash = roundAmount(n);
  } else if (!counted && joining) {
    values.quantity_in_stash = 1;
  }
  const unit = counted ? form.unit ?? getDefaultStashUnit(form.material_type) : null;
  if (joining || form.unit !== saved.unit) values.stash_unit = unit;
  if (joining || form.status !== saved.status) values.stash_status = form.status;
  return { errors, values };
}
