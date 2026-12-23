import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../constants/colors';
import { Space, Typography } from '../../constants/typography';
import { supabase } from '../../lib/supabase';
import { Button, Field, OptionRow, PickerField, Sheet } from '../ui';

/** `name` is null when the craft is known to be set but its name couldn't be loaded. */
export type Craft = { id: string; name: string | null };
type NamedCraft = { id: string; name: string };

export function CraftField({ value, onChange }: { value: Craft | null; onChange: (craft: Craft | null) => void }) {
  const [crafts, setCrafts] = useState<NamedCraft[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Changes whenever the list closes, so a slow "add your own" can't replace what was picked since.
  const visit = useRef(0);

  const load = useCallback(async (): Promise<NamedCraft[] | null> => {
    setFailed(false);
    const { data } = await supabase.from('craft_types').select('id, name').order('name');
    if (data) setCrafts(data);
    else setFailed(true);
    return data;
  }, []);
  useEffect(() => { load(); }, [load]);

  function pick(craft: NamedCraft) {
    onChange(craft);
    close();
  }
  function close() {
    visit.current++;
    setOpen(false);
    setCustom('');
    setError(null);
  }

  async function addCustom() {
    const name = custom.trim();
    if (!name || adding) return;
    const mine = visit.current;
    setAdding(true);
    setError(null);
    // Without the list we can't tell whether this craft already exists.
    const known = crafts ?? (await load());
    const existing = known?.find((c) => c.name.toLowerCase() === name.toLowerCase());
    let craft: NamedCraft | null | undefined = existing;
    if (known && !existing) {
      const { data, error: problem } = await supabase.from('craft_types').insert({ name, is_custom: true }).select('id, name').single();
      if (data) setCrafts([...known, data].sort((a, b) => a.name.localeCompare(b.name)));
      // Already there: added on another device, or by an earlier try whose reply was lost.
      craft = data ?? (problem?.code === '23505' ? (await load())?.find((c) => c.name.toLowerCase() === name.toLowerCase()) : null);
    }
    setAdding(false);
    if (visit.current !== mine) return;
    if (!craft) {
      setError('That craft wasn’t added. Check your connection and try again.');
      return;
    }
    pick(craft);
  }

  const name = value && (value.name ?? crafts?.find((c) => c.id === value.id)?.name ?? 'Saved craft');
  return (
    <>
      <PickerField label="Craft" value={name} placeholder="Pick a craft" onPress={() => { setOpen(true); if (failed) load(); }} onClear={() => onChange(null)} />
      <Sheet visible={open} title="Craft" onClose={close}>
        <Field
          label="Not in the list? Add your own" value={custom} onChangeText={(t) => { setCustom(t); setError(null); }} maxLength={40}
          placeholder="Basket weaving" returnKeyType="done" onSubmitEditing={addCustom} submitBehavior="submit" error={error}
          right={custom.trim() ? <Button label="Add" kind="link" onPress={addCustom} loading={adding} style={styles.add} /> : undefined}
        />
        {crafts?.map((c) => <OptionRow key={c.id} label={c.name} selected={c.id === value?.id} onPress={() => pick(c)} />)}
        {!crafts && (failed ? (
          <View style={styles.failed}>
            <Text style={styles.failedText}>The list of crafts didn’t load.</Text>
            <Button label="Try again" kind="quiet" onPress={load} />
          </View>
        ) : <ActivityIndicator color={Colors.primary} style={styles.loading} />)}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  add: { paddingHorizontal: 16 },
  failed: { gap: Space.md, paddingVertical: Space.md },
  failedText: { ...Typography.body, color: Colors.textSecondary, textAlign: 'center' },
  loading: { marginVertical: Space.xxl },
});
