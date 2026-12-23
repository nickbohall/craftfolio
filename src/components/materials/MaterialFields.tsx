import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Space } from '../../constants/typography';
import { NEEDLE_MATERIALS, NEEDLE_TYPES, YARN_WEIGHTS, typeGroup } from '../../lib/materialUtils';
import { Field } from '../ui';
import { ChoiceField } from './ChoiceField';
import { NUMBER_FIELDS } from './form';
import type { FieldKey, FormErrors, MaterialForm } from './form';

const LABELS: Record<FieldKey, string> = {
  brand: 'Brand', name: 'Yarn name', collection: 'Collection', color_name: 'Color', color_code: 'Color code', dye_lot: 'Dye lot',
  fiber_content: 'Fiber content', yarn_weight: 'Yarn weight', yardage_per_skein: 'Yards per skein', weight_per_skein_grams: 'Grams per skein',
  needle_type: 'Kind', needle_size_mm: 'Size in mm', needle_size_us: 'US size', needle_material: 'Made of', cable_length_inches: 'Cable length in inches',
  notes: 'Notes',
};
const PLACEHOLDERS: Partial<Record<FieldKey, string>> = { fiber_content: '100% merino wool', needle_size_mm: '4.5', needle_size_us: 'US 7', cable_length_inches: '32' };
const CHOICES: Partial<Record<FieldKey, { value: string; label: string }[]>> = {
  yarn_weight: YARN_WEIGHTS.map((w) => ({ value: w, label: w })), needle_type: NEEDLE_TYPES, needle_material: NEEDLE_MATERIALS,
};
/** Short fields that share a line with the next one. */
const PAIRS: [FieldKey, FieldKey][] = [['color_name', 'color_code'], ['color_code', 'color_name'], ['yardage_per_skein', 'weight_per_skein_grams'], ['needle_size_mm', 'needle_size_us']];

export function MaterialFields({ keys, form, errors, onChange }: {
  keys: FieldKey[]; form: MaterialForm; errors: FormErrors; onChange: (key: FieldKey, value: string) => void;
}) {
  // Floss is known by its number, so that comes first and is called that.
  const floss = typeGroup(form.material_type) === 'thread/floss';
  const labels = floss ? { ...LABELS, name: 'Line', color_code: 'Number' } : LABELS;
  const field = (key: FieldKey, style?: object) => {
    const choices = CHOICES[key];
    if (choices) {
      return (
        <ChoiceField
          key={key} label={labels[key]} value={form[key] || null} options={choices} containerStyle={style}
          onChange={(v) => onChange(key, v)} onClear={() => onChange(key, '')}
        />
      );
    }
    const example = key === 'color_code' ? (floss ? '321' : undefined) : key === 'name' && floss ? 'Mouliné Spécial' : PLACEHOLDERS[key];
    return (
      <Field
        key={key} label={labels[key]} value={form[key]} onChangeText={(v) => onChange(key, v)}
        error={errors[key]} placeholder={example} containerStyle={style}
        keyboardType={NUMBER_FIELDS.includes(key) ? 'decimal-pad' : 'default'} multiline={key === 'notes'}
      />
    );
  };
  return (
    <>
      {keys.map((key) => {
        const pair = PAIRS.find((p) => p.includes(key) && keys.includes(p[0]) && keys[keys.indexOf(p[0]) + 1] === p[1]);
        if (!pair) return field(key);
        return key === pair[0] ? <View key={key} style={styles.pair}>{pair.map((k) => field(k, styles.half))}</View> : null;
      })}
    </>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: Space.md },
  half: { flex: 1, minWidth: 0 },
});
