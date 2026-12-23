import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import { Space, Typography } from '../../constants/typography';
import { parseAmount } from '../../lib/forms';
import { getMaterialDisplayName } from '../../lib/materialUtils';
import { roundAmount } from '../../lib/stash';
import { supabase } from '../../lib/supabase';
import { getDefaultStashUnit, isNeedleType } from '../../lib/validation';
import type { MaterialType, StashStatus, StashUnit } from '../../types/database';
import { Button, Sheet } from '../ui';
import { NUMBER_ERROR } from './form';
import { StashAmount } from './StashAmount';

type Saved = { quantity_in_stash: number; stash_unit: StashUnit | null; stash_status: StashStatus };

/** Starts tracking a material that isn't in the stash yet. */
export function AddToStashSheet({ material, onClose, onSaved }: {
  material: { id: string; material_type: string | null; brand: string | null; name: string | null } | null;
  onClose: () => void; onSaved: (id: string, changes: Saved) => void;
}) {
  const type = (material?.material_type ?? 'other') as MaterialType;
  const needle = isNeedleType(type);
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setAmount(''); setUnit(null); setError(null); }, [material?.id]);

  async function save() {
    if (!material) return;
    const n = needle ? 1 : parseAmount(amount);
    if (!n) return setError(NUMBER_ERROR);
    setSaving(true);
    try {
      const changes: Saved = { quantity_in_stash: roundAmount(n), stash_unit: (needle ? null : unit ?? getDefaultStashUnit(type)) as StashUnit | null, stash_status: 'in_stash' };
      const { error: failed } = await supabase.from('materials').update(changes).eq('id', material.id);
      if (failed) throw failed;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onSaved(material.id, changes);
    } catch {
      Alert.alert('Could not add to stash', 'Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet visible={!!material} title="Add to stash" onClose={onClose}>
      {material && (
        <>
          <Text style={styles.name}>{getMaterialDisplayName(material)}</Text>
          {!needle && <StashAmount type={type} amount={amount} unit={unit} error={error} onAmount={setAmount} onUnit={setUnit} autoFocus />}
          <Button label="Add to stash" onPress={save} loading={saving} />
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({ name: { ...Typography.body, color: Colors.textSecondary, marginBottom: Space.lg } });
