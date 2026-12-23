import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, SectionList, StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../constants/colors';
import { Space, Typography } from '../../constants/typography';
import { groupByType, matchesSearch } from '../../lib/materialUtils';
import { supabase } from '../../lib/supabase';
import { EmptyState, Field, Sheet } from '../ui';
import type { MaterialRecord } from './form';
import { MaterialRow } from './MaterialRow';

export type PickerSource = 'stash' | 'favorites';

/** Choose a saved material to use in a project. */
export function MaterialPicker({ source, userId, onClose, onPick }: {
  source: PickerSource | null; userId?: string; onClose: () => void; onPick: (m: MaterialRecord) => void;
}) {
  const [items, setItems] = useState<MaterialRecord[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    if (!source || !userId) return;
    setItems(null);
    setFailed(false);
    const mine = supabase.from('materials').select('*').eq('user_id', userId);
    const { data, error } = await (source === 'stash'
      ? mine.not('quantity_in_stash', 'is', null).neq('stash_status', 'used_up')
      : mine.eq('is_favorited', true)
    ).order('created_at', { ascending: false });
    setFailed(!!error);
    setItems((data as MaterialRecord[] | null) ?? []);
  }, [source, userId]);
  useEffect(() => { setSearch(''); load(); }, [load]);

  const sections = groupByType((items ?? []).filter((m) => matchesSearch(m, search)));
  return (
    <Sheet visible={!!source} title={source === 'favorites' ? 'Pick from favorites' : 'Add from stash'} onClose={onClose} scroll={false}>
      {!items ? (
        <View style={styles.room}><ActivityIndicator color={Colors.primary} style={styles.spinner} /></View>
      ) : failed ? (
        <View style={styles.room}><EmptyState title="Couldn’t load your materials" text="Check your connection." action="Try again" onAction={load} /></View>
      ) : items.length === 0 ? (
        <View style={styles.room}>
          {source === 'favorites'
            ? <EmptyState title="No favorites yet" text="Tap the heart on a material to find it here." />
            : <EmptyState title="Nothing in your stash" text="Add what you have on the Stash tab, then use it in projects." />}
        </View>
      ) : (
        <>
          <Field value={search} onChangeText={setSearch} placeholder="Search name, color or code" autoCorrect={false} containerStyle={styles.search} />
          <SectionList
            sections={sections} keyExtractor={(m) => m.id} stickySectionHeadersEnabled={false} keyboardShouldPersistTaps="handled"
            renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
            renderItem={({ item }) => <MaterialRow material={item} onPress={() => onPick(item)} />}
            ListEmptyComponent={<Text style={styles.none}>Nothing matches.</Text>}
          />
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  room: { height: 260 },
  spinner: { flex: 1 },
  search: { marginBottom: Space.xs },
  section: { ...Typography.label, marginTop: Space.lg },
  none: { ...Typography.body, color: Colors.textSecondary, textAlign: 'center', paddingVertical: Space.xxl },
});
