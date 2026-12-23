import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, SectionList, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Colors } from '../../constants/colors';
import { Space, Typography } from '../../constants/typography';
import { groupByType, matchesSearch } from '../../lib/materialUtils';
import { EmptyState, Field, Sheet } from '../ui';
import type { MaterialRecord } from './form';
import { MaterialRow } from './MaterialRow';
import { SEARCH_PLACEHOLDER, ViewTabs, fetchAllMaterials, inView } from './views';
import type { MaterialView } from './views';

const EMPTY: Record<MaterialView, { title: string; text: string }> = {
  stash: { title: 'Nothing in your stash', text: 'Materials from your other projects are under All.' },
  favorites: { title: 'No favorites yet', text: 'Tap the heart on a material to find it here.' },
  all: { title: 'Nothing saved yet', text: 'Close this and add your first material.' },
};

/** Choose a saved material to use in a project. */
export function MaterialPicker({ visible, userId, onClose, onPick }: {
  visible: boolean; userId?: string; onClose: () => void; onPick: (m: MaterialRecord) => void;
}) {
  const { height } = useWindowDimensions();
  const [items, setItems] = useState<MaterialRecord[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  // Until they choose a view: the stash, or everything if the stash is empty.
  const [chosen, setChosen] = useState<MaterialView | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const id = ++request.current; // a reply to an earlier opening is ignored
    if (!visible || !userId) return;
    setItems(null);
    setFailed(false);
    setSearch('');
    try {
      const all = await fetchAllMaterials<MaterialRecord>(userId);
      if (id === request.current) setItems(all);
    } catch {
      if (id === request.current) setFailed(true);
    }
  }, [visible, userId]);
  useEffect(() => { load(); }, [load]);

  // What is used up can't be used again, but it is still under All.
  const usable = (m: MaterialRecord, view: MaterialView) => inView(m, view) && !(view === 'stash' && m.stash_status === 'used_up');
  const view = chosen ?? (items?.some((m) => usable(m, 'stash')) ? 'stash' : 'all');
  const shown = (items ?? []).filter((m) => usable(m, view));
  return (
    <Sheet visible={visible} title="Choose a material" onClose={onClose} scroll={false}>
      <View style={[styles.room, { height: height * 0.64 }]}>
        {failed ? (
          <EmptyState title="Couldn’t load your materials" text="Check your connection." action="Try again" onAction={load} />
        ) : !items ? (
          <ActivityIndicator color={Colors.primary} style={styles.spinner} />
        ) : (
          <SectionList
            sections={groupByType(shown.filter((m) => matchesSearch(m, search)))} keyExtractor={(m) => m.id}
            stickySectionHeadersEnabled={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
            ListHeaderComponent={items.length > 0 ? (
              <>
                <Field
                  value={search} onChangeText={setSearch} placeholder={SEARCH_PLACEHOLDER} accessibilityLabel="Search materials" autoCorrect={false}
                  returnKeyType="search" containerStyle={styles.search}
                />
                <ViewTabs value={view} onChange={setChosen} />
              </>
            ) : null}
            renderSectionHeader={({ section }) => <Text style={styles.section} accessibilityRole="header">{section.title}</Text>}
            renderItem={({ item }) => <MaterialRow material={item} onPress={() => onPick(item)} />}
            ListEmptyComponent={shown.length === 0 ? <EmptyState {...EMPTY[view]} /> : <Text style={styles.none}>Nothing matches.</Text>}
          />
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  room: { flexShrink: 1 },
  spinner: { flex: 1 },
  search: { marginBottom: Space.xs },
  section: { ...Typography.label, fontSize: 15, marginTop: Space.lg },
  none: { ...Typography.body, color: Colors.textSecondary, textAlign: 'center', paddingVertical: Space.xxl },
});
