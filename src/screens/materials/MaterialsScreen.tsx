import React, { useCallback, useMemo, useState } from 'react';
import { Alert, RefreshControl, SectionList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AddButton, Button, Chip, EmptyState, IconButton, OptionRow, Sheet, TabHeader } from '../../components/ui';
import { AddToStashSheet } from '../../components/materials/AddToStashSheet';
import { MaterialRow } from '../../components/materials/MaterialRow';
import type { RowMaterial } from '../../components/materials/MaterialRow';
import { MaterialsSkeleton } from '../../components/SkeletonCards';
import { Colors } from '../../constants/colors';
import { Fonts, GUTTER, Radius, Space, Typography } from '../../constants/typography';
import { useAuth } from '../../hooks/useAuth';
import { MATERIAL_TYPES, getMaterialDisplayName, groupByType, matchesSearch, typeGroup } from '../../lib/materialUtils';
import { supabase } from '../../lib/supabase';
import type { MaterialType } from '../../types/database';

const mascotNeutral = require('../../../assets/images/mascot-neutral.png');

type RootStackParamList = {
  AddMaterial: { projectId: string; materialId?: string };
};
type Segment = 'stash' | 'favorites';
type Material = RowMaterial & { id: string; dye_lot: string | null; is_favorited: boolean; created_at: string };

const COLUMNS = 'id, material_type, brand, name, color_name, color_code, dye_lot, fiber_content, yarn_weight, needle_size_mm, needle_size_us, needle_type, needle_material, quantity_in_stash, stash_unit, stash_status, is_favorited, created_at';
const OFFLINE = 'Check your connection and try again.';

export default function MaterialsScreen() {
  const { user } = useAuth();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  // Everything in the stash or favorited; each segment shows its part.
  const [materials, setMaterials] = useState<Material[]>([]);
  const [load, setLoad] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [refreshing, setRefreshing] = useState(false);

  const [segment, setSegment] = useState<Segment>('stash');
  const [search, setSearch] = useState('');
  const [showUsedUp, setShowUsedUp] = useState(false);
  const [filterType, setFilterType] = useState<MaterialType | null>(null);
  const [choosingType, setChoosingType] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [removing, setRemoving] = useState(false);
  const [adding, setAdding] = useState<Material | null>(null);

  const fetchMaterials = useCallback(async () => {
    if (!user) return;
    const mine = () => supabase.from('materials').select(COLUMNS).eq('user_id', user.id);
    const [stash, favorites] = await Promise.all([mine().not('quantity_in_stash', 'is', null), mine().eq('is_favorited', true)]);
    setRefreshing(false);
    // Keep what is already on screen when a refresh fails.
    if (stash.error || favorites.error) return setLoad((was) => (was === 'ready' ? was : 'failed'));
    const byId = new Map([...stash.data, ...favorites.data].map((m) => [m.id, m as Material]));
    setMaterials([...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)));
    setLoad('ready');
  }, [user]);
  useFocusEffect(useCallback(() => { fetchMaterials(); }, [fetchMaterials]));

  const inSegment = useMemo(
    () => materials.filter((m) => (segment === 'stash' ? m.quantity_in_stash != null : m.is_favorited)),
    [materials, segment],
  );
  const hiddenUsedUp = segment === 'stash' && !showUsedUp;
  const listed = hiddenUsedUp ? inSegment.filter((m) => m.stash_status !== 'used_up') : inSegment;
  const types = groupByType(listed).map((s) => s.type);
  // A filter whose last item went away no longer applies.
  if (filterType && !types.includes(filterType)) setFilterType(null);
  const shown = listed.filter((m) => (!filterType || typeGroup(m.material_type) === filterType) && matchesSearch(m, search));
  const selected = shown.filter((m) => selectedIds.includes(m.id));
  const selecting = selected.length > 0;
  const usedUpCount = segment === 'stash' ? inSegment.filter((m) => m.stash_status === 'used_up').length : 0;

  function update(id: string, changes: Partial<Material>) {
    setMaterials((prev) => prev.map((m) => (m.id === id ? { ...m, ...changes } : m)));
  }
  function switchTo(next: Segment) {
    setSegment(next);
    setFilterType(null);
    setSelectedIds([]);
  }
  function toggleSelected(id: string) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((other) => other !== id) : [...prev, id]));
  }

  async function toggleFavorite(m: Material) {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const { error } = await supabase.from('materials').update({ is_favorited: !m.is_favorited }).eq('id', m.id);
    if (error) return Alert.alert('Could not update favorites', OFFLINE);
    update(m.id, { is_favorited: !m.is_favorited });
  }

  function confirmRemove() {
    const ids = selected.map((m) => m.id);
    const what = ids.length === 1 ? getMaterialDisplayName(selected[0]) : `${ids.length} materials`;
    Alert.alert('Remove from stash?', `We’ll stop counting ${what}. Projects keep what they used.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove', style: 'destructive',
        onPress: async () => {
          setRemoving(true);
          const changes = { quantity_in_stash: null, stash_unit: null, stash_status: 'in_stash' as const };
          const { error } = await supabase.from('materials').update(changes).in('id', ids);
          setRemoving(false);
          if (error) return Alert.alert('Could not remove from stash', OFFLINE);
          setMaterials((prev) => prev.map((m) => (ids.includes(m.id) ? { ...m, ...changes } : m)));
          setSelectedIds([]);
        },
      },
    ]);
  }

  const add = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    navigation.navigate('AddMaterial', { projectId: '' });
  };

  if (load !== 'ready') {
    return (
      <View style={styles.container}>
        <TabHeader title="Stash" />
        {load === 'loading' ? <MaterialsSkeleton /> : (
          <EmptyState
            title="Couldn’t load your stash" text="Check your connection. Your materials are safe." action="Try again"
            onAction={() => { setLoad('loading'); fetchMaterials(); }}
          />
        )}
      </View>
    );
  }

  const typeLabel = MATERIAL_TYPES.find((t) => t.value === filterType)?.plural;
  const showFilters = types.length > 1 || usedUpCount > 0;
  const empty = inSegment.length === 0
    ? segment === 'stash'
      ? <EmptyState image={mascotNeutral} title="What’s in your stash?" text="Add yarn, floss, fabric and tools, and see what you have before you buy more." action="Add to stash" onAction={add} />
      : <EmptyState image={mascotNeutral} title="No favorites yet" text="Tap the heart on a material you’d use again, and it will be here." />
    : search.trim() || filterType
      ? <EmptyState title="Nothing matches" text="Try a different search or filter." action="Clear search and filter" onAction={() => { setSearch(''); setFilterType(null); }} />
      : <EmptyState title="All used up" text="Everything you were tracking is finished." action="Show used up" onAction={() => setShowUsedUp(true)} />;

  return (
    <View style={styles.container}>
      <TabHeader title="Stash">
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={Colors.onLavender} />
          <TextInput
            style={styles.searchInput} value={search} onChangeText={setSearch} placeholder="Search name, color or code" accessibilityLabel="Search materials"
            placeholderTextColor="#5C4C80" returnKeyType="search" autoCorrect={false}
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch('')} hitSlop={13} accessibilityRole="button" accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={18} color={Colors.onLavender} />
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.segments}>
          {(['stash', 'favorites'] as const).map((s) => (
            <TouchableOpacity
              key={s} style={[styles.segment, segment === s && styles.segmentActive]} onPress={() => switchTo(s)}
              accessibilityRole="button" accessibilityState={{ selected: segment === s }}
            >
              <Text style={styles.segmentText}>{s === 'stash' ? 'Stash' : 'Favorites'}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </TabHeader>

      <SectionList
        sections={groupByType(shown)}
        keyExtractor={(m) => m.id}
        contentContainerStyle={styles.list}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchMaterials(); }} tintColor={Colors.primary} colors={[Colors.primary]} />}
        ListHeaderComponent={showFilters ? (
          <View style={styles.filters}>
            {types.length > 1 && <Chip menu label={typeLabel ?? 'Type'} active={!!filterType} onPress={() => setChoosingType(true)} />}
            {usedUpCount > 0 && <Chip label="Show used up" active={showUsedUp} onPress={() => setShowUsedUp(!showUsedUp)} />}
          </View>
        ) : null}
        ListEmptyComponent={empty}
        renderSectionHeader={({ section }) => <Text style={styles.section} accessibilityRole="header">{section.title}</Text>}
        renderItem={({ item: m }) => {
          const name = getMaterialDisplayName(m);
          const isSelected = selected.includes(m);
          return (
            <MaterialRow
              material={m} selected={isSelected}
              onPress={() => (selecting ? toggleSelected(m.id) : navigation.navigate('AddMaterial', { projectId: '', materialId: m.id }))}
              onLongPress={segment === 'stash' ? () => toggleSelected(m.id) : undefined}
            >
              {selecting ? (
                <IconButton
                  icon={isSelected ? 'checkmark-circle' : 'ellipse-outline'} color={isSelected ? Colors.primary : Colors.textTertiary}
                  label={`${isSelected ? 'Unselect' : 'Select'} ${name}`} onPress={() => toggleSelected(m.id)} style={styles.rowIcon}
                />
              ) : (
                <>
                  {segment === 'favorites' && m.quantity_in_stash == null && (
                    <IconButton icon="basket-outline" size={21} label={`Add ${name} to stash`} onPress={() => setAdding(m)} />
                  )}
                  <IconButton
                    icon={m.is_favorited ? 'heart' : 'heart-outline'} size={21} color={m.is_favorited ? Colors.warning : Colors.textTertiary}
                    label={m.is_favorited ? `Remove ${name} from favorites` : `Add ${name} to favorites`} onPress={() => toggleFavorite(m)} style={styles.rowIcon}
                  />
                </>
              )}
            </MaterialRow>
          );
        }}
      />

      {selecting ? (
        <View style={styles.selection}>
          <Button label="Cancel" kind="link" onPress={() => setSelectedIds([])} style={styles.cancel} />
          <Button label={`Remove ${selected.length} from stash`} onPress={confirmRemove} loading={removing} style={styles.remove} />
        </View>
      ) : segment === 'stash' && inSegment.length > 0 ? <AddButton label="Add to stash" onPress={add} /> : null}

      <Sheet visible={choosingType} title="Type" onClose={() => setChoosingType(false)}>
        <OptionRow label="All types" selected={!filterType} onPress={() => { setFilterType(null); setChoosingType(false); }} />
        {MATERIAL_TYPES.filter((t) => types.includes(t.value)).map((t) => (
          <OptionRow key={t.value} label={t.plural} selected={filterType === t.value} onPress={() => { setFilterType(t.value); setChoosingType(false); }} />
        ))}
      </Sheet>
      <AddToStashSheet material={adding} onClose={() => setAdding(null)} onSaved={(id, changes) => { update(id, changes); setAdding(null); }} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: Space.sm, height: 46, paddingHorizontal: 14, marginTop: Space.sm,
    borderRadius: Radius.pill, backgroundColor: '#FFFFFF80',
  },
  searchInput: { flex: 1, minWidth: 0, height: '100%', fontFamily: Fonts.body, fontSize: 16, color: Colors.onLavender },
  segments: { flexDirection: 'row', gap: Space.xl, marginTop: Space.xs },
  segment: { minHeight: 44, justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: 'transparent' },
  segmentActive: { borderBottomColor: Colors.onLavender },
  segmentText: { fontFamily: Fonts.titleMedium, fontSize: 17, color: Colors.onLavender },
  list: { flexGrow: 1, paddingHorizontal: GUTTER, paddingTop: Space.md, paddingBottom: 100 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  section: { ...Typography.label, fontSize: 15, marginTop: Space.xl },
  rowIcon: { marginRight: -9 },
  selection: {
    flexDirection: 'row', alignItems: 'center', gap: Space.sm, paddingHorizontal: GUTTER, paddingVertical: Space.md,
    borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.surface,
  },
  cancel: { paddingHorizontal: Space.sm },
  remove: { flex: 1, paddingHorizontal: Space.sm },
});
