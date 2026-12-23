import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../constants/colors';
import { Radius, Space, Typography } from '../../constants/typography';
import { formatAmount, isCounted } from '../../lib/stash';
import type { UsageUnit } from '../../lib/stash';
import { isNeedleType } from '../../lib/validation';
import type { MaterialType } from '../../types/database';
import { Button, Chip, Field } from '../ui';
import type { MaterialRecord } from './form';
import { MaterialRow } from './MaterialRow';

/** A material picked from the stash or favorites: what it is, and how much of it this project used. */
export function UseMaterial({ material: m, amount, unit, error, onAmount, onUnit, onChange }: {
  material: MaterialRecord; amount: string; unit: UsageUnit; error: string | null;
  onAmount: (v: string) => void; onUnit: (u: UsageUnit) => void; onChange: () => void;
}) {
  const yarn = m.material_type === 'yarn';
  const missing = isCounted(m) && yarn && ((unit === 'grams' && !m.weight_per_skein_grams) || (unit === 'yards' && !m.yardage_per_skein));
  const hint = missing
    ? `This yarn has no ${unit} per skein saved, so your stash won’t change.`
    : isCounted(m) ? `You have ${formatAmount(m.quantity_in_stash!, m.stash_unit)}. Leave this empty if you’re not sure.` : 'Leave this empty if you’re not sure.';
  return (
    <>
      <View style={styles.summary}>
        <MaterialRow material={m} />
        <Button label="Change" kind="link" onPress={onChange} style={styles.change} />
      </View>
      {!isNeedleType(m.material_type as MaterialType) && (
        <>
          <Field
            label="How much did you use?" value={amount} onChangeText={onAmount} error={error} hint={hint} placeholder="2" keyboardType="decimal-pad"
            right={!yarn && !!m.stash_unit && <Text style={styles.unit}>{m.stash_unit}</Text>}
          />
          {yarn && (
            <View style={styles.chips}>
              {(['skeins', 'grams', 'yards'] as const).map((u) => <Chip key={u} label={u} active={unit === u} onPress={() => onUnit(u)} />)}
            </View>
          )}
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  summary: { marginTop: Space.sm, marginBottom: Space.xl, paddingHorizontal: Space.lg, borderRadius: Radius.lg, backgroundColor: Colors.surface },
  change: { alignSelf: 'flex-start', paddingHorizontal: 0 },
  unit: { ...Typography.body, color: Colors.textSecondary, paddingRight: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, marginBottom: Space.lg },
});
