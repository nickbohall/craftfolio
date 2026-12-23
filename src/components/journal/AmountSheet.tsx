import React, { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../constants/colors';
import { Fonts, Space, Typography } from '../../constants/typography';
import { parseAmount } from '../../lib/forms';
import { formatAmount, isCounted, quantityText, setMaterialUse, toStashUnit } from '../../lib/stash';
import type { StashResult, UsageUnit } from '../../lib/stash';
import { Button, Chip, Field, Sheet } from '../ui';
import { materialWords, readUse, stashUnit } from './materialUse';
import type { ProjectMaterial } from './materialUse';

const PER_SKEIN = { grams: 'how much a skein weighs', yards: 'how many yards are in a skein' };

/** What to tell someone when their stash didn't simply go down by the amount they typed. */
function stashNote(pm: ProjectMaterial, amount: number | null, unit: UsageUnit, result: StashResult): [string, string] | null {
  const m = pm.materials;
  if (result.short > 0) {
    return ['That’s more than your stash had', `It was ${formatAmount(result.short, stashUnit(m))} short, so your stash is now at 0.`];
  }
  if (amount && unit !== 'skeins' && isCounted(m) && toStashUnit(amount, unit, m) == null) {
    const same = result.quantity_in_stash === m.quantity_in_stash;
    return [
      same ? 'Saved, but your stash count didn’t change' : 'Saved, and what it took before is back in your stash',
      `We don’t know ${PER_SKEIN[unit]}. To take this out of your stash, enter it in skeins.`,
    ];
  }
  return null;
}

/** Edits how much of one material a project used. */
export function AmountSheet({ pm, onClose, onSaving, onSaved, onFailed }: {
  pm: ProjectMaterial | null; onClose: () => void;
  onSaving: () => void; onSaved: (linkId: string, quantity: string | null, result: StashResult) => void; onFailed: () => void;
}) {
  const [value, setValue] = useState('');
  const [unit, setUnit] = useState<UsageUnit>('skeins');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Each opening gets a number, so a late reply can tell whether its own sheet is still the one on screen.
  const opening = useRef(0);

  useEffect(() => {
    opening.current++;
    setSaving(false);
    setError(null);
    if (!pm) return;
    const saved = readUse(pm);
    setValue(saved.amount == null ? '' : String(saved.amount));
    setUnit(saved.unit);
  }, [pm?.id]);

  async function save() {
    if (!pm) return;
    const amount = parseAmount(value);
    if (amount === undefined) return setError('Enter a number, like 2 or 2.5.');
    const saved = readUse(pm);
    if (amount === saved.amount && (unit === saved.unit || amount === null)) return onClose();

    const mine = opening.current;
    const close = () => { if (opening.current === mine) onClose(); };
    const { full } = materialWords(pm.materials);
    setSaving(true);
    onSaving();
    try {
      const quantity = quantityText(amount, unit, pm.materials.material_type);
      const result = await setMaterialUse(pm.id, quantity);
      onSaved(pm.id, quantity, result);
      const note = stashNote(pm, amount, unit, result);
      // The sheet closes after the message: iOS drops an alert shown while a sheet is sliding away.
      if (note) Alert.alert(note[0], opening.current === mine ? note[1] : `${full}: ${note[1]}`, [{ text: 'OK', onPress: close }]);
      else close();
    } catch {
      onFailed();
      Alert.alert('Couldn’t save the amount', `Check your connection and try again. This was for ${full}.`);
    } finally {
      if (opening.current === mine) setSaving(false);
    }
  }

  const yarn = pm?.materials.material_type === 'yarn';
  const shownUnit = pm && (yarn ? unit : stashUnit(pm.materials));
  const unreadable = pm?.quantity_used?.trim() && readUse(pm).amount == null ? `You wrote “${pm.quantity_used.trim()}” before.` : null;
  return (
    <Sheet visible={!!pm} title="Amount used" onClose={onClose}>
      {pm && (
        <>
          <Text style={styles.name}>{materialWords(pm.materials).full}</Text>
          {unreadable && <Text style={styles.before}>{unreadable}</Text>}
          {/* Save sits beside the amount so that everything fits above the keyboard on a small phone. */}
          <View style={styles.entry}>
            <Field
              accessibilityLabel="Amount" accessibilityHint={shownUnit ? `In ${shownUnit}` : undefined} value={value} error={error} placeholder="2.5"
              onChangeText={(text) => { setValue(text); setError(null); }} keyboardType="decimal-pad" autoFocus
              right={!!shownUnit && <Text style={styles.unit}>{shownUnit}</Text>} containerStyle={styles.field}
            />
            <Button label="Save" onPress={save} loading={saving} style={styles.save} />
          </View>
          {yarn && (
            <View style={styles.units}>
              {(['skeins', 'grams', 'yards'] as const).map((u) => <Chip key={u} label={u} active={unit === u} onPress={() => setUnit(u)} />)}
            </View>
          )}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  name: { ...Typography.body, color: Colors.textSecondary, marginBottom: Space.md },
  before: { ...Typography.label, marginBottom: Space.sm },
  entry: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  field: { flex: 1, marginBottom: 10 },
  save: { minWidth: 96 },
  unit: { fontFamily: Fonts.bodyMedium, fontSize: 16, color: Colors.textSecondary, paddingRight: 14 },
  units: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, marginBottom: Space.xs },
});
