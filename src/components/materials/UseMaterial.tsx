import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../constants/colors';
import { Radius, Space, Typography } from '../../constants/typography';
import { formatAmount, isCounted } from '../../lib/stash';
import type { UsageUnit } from '../../lib/stash';
import { getDefaultStashUnit, isNeedleType } from '../../lib/validation';
import type { MaterialType } from '../../types/database';
import { Button, Chip, Field } from '../ui';
import type { MaterialRecord } from './form';
import { MaterialRow } from './MaterialRow';

const NOT_SURE = 'Leave this empty if you’re not sure.';

type AmountProps = { amount: string; unit: UsageUnit; error: string | null; onAmount: (v: string) => void; onUnit: (u: UsageUnit) => void };

/** "How much did you use?" Yarn can be counted in skeins, grams or yards; everything else in its stash unit. Nothing for needles. */
export function UsedAmount({ type, stashUnit, hint = NOT_SURE, amount, unit, error, onAmount, onUnit }: AmountProps & {
  type: string | null; stashUnit: string | null; hint?: string;
}) {
  if (isNeedleType(type as MaterialType)) return null;
  const yarn = type === 'yarn';
  const shown = stashUnit ?? getDefaultStashUnit(type as MaterialType);
  return (
    <>
      <Field
        label="How much did you use?" value={amount} onChangeText={onAmount} error={error} hint={hint} placeholder="2" keyboardType="decimal-pad"
        right={!yarn && !!shown && <Text style={styles.unit}>{shown}</Text>} containerStyle={yarn && styles.tight}
      />
      {yarn && (
        <View style={styles.chips}>
          {(['skeins', 'grams', 'yards'] as const).map((u) => <Chip key={u} label={u} active={unit === u} onPress={() => onUnit(u)} />)}
        </View>
      )}
    </>
  );
}

/** A material chosen from the ones already saved: what it is, and how much of it this project used. */
export function UseMaterial({ material: m, onChange, ...amount }: AmountProps & { material: MaterialRecord; onChange: () => void }) {
  const { unit } = amount;
  const missing = isCounted(m) && m.material_type === 'yarn' && ((unit === 'grams' && !m.weight_per_skein_grams) || (unit === 'yards' && !m.yardage_per_skein));
  const hint = missing
    ? `This yarn has no ${unit} per skein saved, so your stash won’t change.`
    : isCounted(m) ? `You have ${formatAmount(m.quantity_in_stash!, m.stash_unit)}. ${NOT_SURE}` : NOT_SURE;
  return (
    <>
      <View style={styles.summary}>
        <MaterialRow material={m} />
        <Button label="Change" kind="link" onPress={onChange} style={styles.change} />
      </View>
      <UsedAmount type={m.material_type} stashUnit={m.stash_unit} hint={hint} {...amount} />
    </>
  );
}

const styles = StyleSheet.create({
  summary: { marginTop: Space.sm, marginBottom: Space.xl, paddingHorizontal: Space.lg, borderRadius: Radius.lg, backgroundColor: Colors.surface },
  change: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  unit: { ...Typography.body, color: Colors.textSecondary, paddingRight: 14 },
  tight: { marginBottom: Space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, marginBottom: Space.lg },
});
