import React from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { Colors } from '../../constants/colors';
import { Fonts, Space, Typography } from '../../constants/typography';
import { STASH_STATUSES } from '../../lib/materialUtils';
import { getDefaultStashUnit, isNeedleType } from '../../lib/validation';
import type { MaterialType } from '../../types/database';
import { Chip, Field } from '../ui';
import { withAmount, withStatus } from './form';
import type { MaterialForm } from './form';

/** "How much do you have?", with skeins or cards for floss. */
export function StashAmount({ type, amount, unit, error, onAmount, onUnit, autoFocus, label = 'How much do you have?' }: {
  type: MaterialType | null; amount: string; unit: string | null; error?: string | null; onAmount: (v: string) => void; onUnit: (v: string) => void; autoFocus?: boolean; label?: string;
}) {
  const shown = unit ?? getDefaultStashUnit(type);
  const choose = type === 'thread/floss';
  return (
    <>
      <Field
        label={label} value={amount} onChangeText={onAmount} error={error} placeholder="2" keyboardType="decimal-pad" autoFocus={autoFocus}
        right={!choose && !!shown && <Text style={styles.unit}>{shown}</Text>} containerStyle={choose && styles.tight}
      />
      {choose && (
        <View style={styles.chips}>
          {['skeins', 'cards'].map((u) => <Chip key={u} label={u} active={shown === u} onPress={() => onUnit(u)} />)}
        </View>
      )}
    </>
  );
}

/** A labelled switch. */
export function SwitchRow({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.switchRow}>
      <View style={styles.switchWords}>
        <Text style={styles.switchLabel}>{label}</Text>
        {!!hint && <Text style={Typography.small}>{hint}</Text>}
      </View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ false: Colors.borderStrong, true: Colors.primary }} thumbColor={Colors.white} />
    </View>
  );
}

/** The stash part of the material form. `optional` adds the switch; `editing` adds the status; `left` asks what remains after a project used some. */
export function StashFields({ form, error, onChange, optional, editing, left }: {
  form: MaterialForm; error?: string; onChange: (next: MaterialForm) => void; optional?: boolean; editing?: boolean; left?: boolean;
}) {
  return (
    <View style={styles.section}>
      {optional && (
        <SwitchRow
          label="Keep in stash" hint={editing ? undefined : 'Track what you have left of this'} value={form.inStash}
          onChange={(inStash) => onChange({ ...form, inStash })}
        />
      )}
      {form.inStash && !isNeedleType(form.material_type) && (
        <StashAmount
          type={form.material_type} amount={form.amount} unit={form.unit} error={error} label={left ? 'How much is left?' : undefined}
          onAmount={(v) => onChange(withAmount(form, v))} onUnit={(unit) => onChange({ ...form, unit })}
        />
      )}
      {form.inStash && editing && (
        <>
          <Text style={styles.label}>Status</Text>
          <View style={styles.chips}>
            {STASH_STATUSES.map((s) => <Chip key={s.value} label={s.label} active={form.status === s.value} onPress={() => onChange(withStatus(form, s.value))} />)}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: Space.xs },
  unit: { ...Typography.body, color: Colors.textSecondary, paddingRight: 14 },
  tight: { marginBottom: Space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, marginBottom: Space.lg },
  label: { ...Typography.label, marginBottom: 6 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Space.md, minHeight: 52, marginBottom: Space.md },
  switchWords: { flex: 1 },
  switchLabel: { ...Typography.body, fontFamily: Fonts.bodyMedium },
});
