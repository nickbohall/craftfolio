import React, { useState, useCallback, useMemo } from 'react';
import {
  View, Text, Image, TextInput, TouchableOpacity, FlatList, ScrollView, StyleSheet, RefreshControl, useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Colors } from '../../constants/colors';
import { Fonts, GUTTER, Radius, Space, Typography } from '../../constants/typography';
import { AddButton, Chip, EmptyState, OptionRow, STATUS, Sheet, TabHeader, Tag } from '../../components/ui';
import { supabase } from '../../lib/supabase';
import { FREE_PROJECT_LIMIT } from '../../lib/plan';
import { toDateString } from '../../lib/forms';
import { useAuth } from '../../hooks/useAuth';
import { usePremium } from '../../hooks/usePremium';
import { JournalSkeleton } from '../../components/SkeletonCards';

const mascotHappy = require('../../../assets/images/mascot-happy.png');
const mascotIcon = require('../../../assets/images/mascot-icon.png');

type RootStackParamList = {
  Tabs: undefined;
  AddPhotos: undefined;
  ProjectDetail: { projectId: string };
  Upgrade: undefined;
};

type Project = {
  id: string;
  title: string;
  status: string;
  created_at: string;
  date_completed: string | null;
  made_for: string | null;
  craft_types: { name: string } | null;
  project_photos: { storage_url: string; is_cover: boolean; sort_order: number }[];
};

type StatusFilter = 'all' | 'not_started' | 'in_progress' | 'completed' | 'abandoned';

type ActiveModal = 'status' | 'craft' | 'madeFor' | null;

const CARD_GAP = 14;

const STATUS_LABELS: Record<StatusFilter, string> = {
  all: 'Any status',
  in_progress: STATUS.in_progress.label,
  completed: STATUS.completed.label,
  not_started: STATUS.not_started.label,
  abandoned: STATUS.abandoned.label,
};

export default function JournalScreen() {
  const { user } = useAuth();
  const { whenReady } = usePremium();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { width } = useWindowDimensions();
  const cardWidth = (width - GUTTER * 2 - CARD_GAP) / 2;
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Search + filter + sort state
  const [sortNewestFirst, setSortNewestFirst] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<StatusFilter>('all');
  const [filterCraft, setFilterCraft] = useState<string | null>(null);
  const [filterMadeFor, setFilterMadeFor] = useState<string | null>(null);
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);

  async function handleAddProject() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const allowed = projects.length < FREE_PROJECT_LIMIT || (await whenReady());
    // The Pro check can take a moment; do nothing if they have moved on.
    if (navigation.isFocused()) navigation.navigate(allowed ? 'AddPhotos' : 'Upgrade');
  }

  const fetchProjects = useCallback(async () => {
    if (!user) return;

    const { data, error } = await supabase
      .from('projects')
      .select('id, title, status, created_at, date_completed, made_for, craft_types(name), project_photos(storage_url, is_cover, sort_order)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    // Keep what is already on screen when a refresh fails.
    setLoadFailed(!!error);
    if (data) setProjects(data as unknown as Project[]);
    setLoading(false);
    setRefreshing(false);
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      fetchProjects();
    }, [fetchProjects])
  );

  // Derive unique craft types and "made for" values for filter options
  const craftTypes = useMemo(() => {
    const names = projects
      .map((p) => p.craft_types?.name)
      .filter((n): n is string => !!n);
    return [...new Set(names)].sort();
  }, [projects]);

  const madeForValues = useMemo(() => {
    const values = projects
      .map((p) => p.made_for)
      .filter((v): v is string => !!v && v.trim().length > 0);
    return [...new Set(values)].sort();
  }, [projects]);

  // A filter whose last project was renamed or deleted no longer applies.
  if (filterCraft && !craftTypes.includes(filterCraft)) setFilterCraft(null);
  if (filterMadeFor && !madeForValues.includes(filterMadeFor)) setFilterMadeFor(null);

  // Apply search, filters, and sorting (always newest first)
  const filteredProjects = useMemo(() => {
    let result = [...projects];

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      result = result.filter((p) =>
        p.title.toLowerCase().includes(q) ||
        (p.craft_types?.name?.toLowerCase().includes(q)) ||
        (p.made_for?.toLowerCase().includes(q))
      );
    }

    if (filterStatus !== 'all') {
      result = result.filter((p) => p.status === filterStatus);
    }
    if (filterCraft) {
      result = result.filter((p) => p.craft_types?.name === filterCraft);
    }
    if (filterMadeFor) {
      result = result.filter((p) => p.made_for === filterMadeFor);
    }

    result.sort((a, b) => {
      const day = (p: Project) => p.date_completed ?? toDateString(new Date(p.created_at));
      const order = day(a).localeCompare(day(b)) || a.created_at.localeCompare(b.created_at);
      return sortNewestFirst ? -order : order;
    });

    return result;
  }, [projects, searchQuery, sortNewestFirst, filterStatus, filterCraft, filterMadeFor]);

  function getCoverUrl(photos: Project['project_photos']): string | null {
    if (!photos || photos.length === 0) return null;
    const cover = photos.find((p) => p.is_cover);
    return cover?.storage_url ?? photos[0]?.storage_url ?? null;
  }

  function handleRefresh() {
    setRefreshing(true);
    fetchProjects();
  }

  if (loading) {
    return (
      <View style={styles.container}>
        <TabHeader title="Journal" />
        <JournalSkeleton />
      </View>
    );
  }

  if (loadFailed && projects.length === 0) {
    return (
      <View style={styles.container}>
        <TabHeader title="Journal" />
        <EmptyState title="Couldn’t load your journal" text="Check your connection. Your projects are safe." action="Try again" onAction={() => { setLoading(true); fetchProjects(); }} />
      </View>
    );
  }

  if (projects.length === 0) {
    return (
      <View style={styles.container}>
        <TabHeader title="Journal" />
        <EmptyState
          image={mascotHappy}
          title="What have you made?"
          text="Start with something you gave away. Add a photo, who it was for, and what you used."
          action="Add your first project"
          onAction={handleAddProject}
        />
      </View>
    );
  }

  const closeSheet = () => setActiveModal(null);
  const filtering = filterStatus !== 'all' || !!filterCraft || !!filterMadeFor || !!searchQuery.trim();
  const clearFilters = () => { setFilterStatus('all'); setFilterCraft(null); setFilterMadeFor(null); setSearchQuery(''); };

  return (
    <View style={styles.container}>
      <TabHeader
        title="Journal"
        right={
          <TouchableOpacity
            style={styles.sort} onPress={() => setSortNewestFirst((prev) => !prev)} hitSlop={8}
            accessibilityRole="button" accessibilityLabel={`Sorted by ${sortNewestFirst ? 'newest' : 'oldest'} first`}
          >
            <Ionicons name="swap-vertical" size={17} color={Colors.onLavender} />
            <Text style={styles.sortText}>{sortNewestFirst ? 'Newest' : 'Oldest'}</Text>
          </TouchableOpacity>
        }
      >
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={Colors.onLavender} />
          <TextInput
            style={styles.searchInput} value={searchQuery} onChangeText={setSearchQuery}
            placeholder="Search projects or people" accessibilityLabel="Search projects or people"
            placeholderTextColor="#5C4C80" returnKeyType="search" autoCorrect={false}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={18} color={Colors.onLavender} />
            </TouchableOpacity>
          )}
        </View>
      </TabHeader>

      <FlatList
        data={filteredProjects}
        keyExtractor={(item) => item.id}
        numColumns={2}
        columnWrapperStyle={styles.row}
        contentContainerStyle={styles.grid}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filters} contentContainerStyle={styles.filtersContent}>
            <Chip menu label={filterMadeFor ? `For ${filterMadeFor}` : 'Made for'} active={!!filterMadeFor} onPress={() => setActiveModal('madeFor')} />
            <Chip menu label={filterCraft ?? 'Craft'} active={!!filterCraft} onPress={() => setActiveModal('craft')} />
            <Chip menu label={filterStatus === 'all' ? 'Status' : STATUS_LABELS[filterStatus]} active={filterStatus !== 'all'} onPress={() => setActiveModal('status')} />
          </ScrollView>
        }
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
        ListEmptyComponent={
          <EmptyState title="Nothing matches" text="Try a different search or filter." action={filtering ? 'Clear filters' : undefined} onAction={clearFilters} />
        }
        renderItem={({ item }) => {
          const status = STATUS[item.status];
          const detail = [item.made_for?.trim() ? `For ${item.made_for.trim()}` : null, item.craft_types?.name].filter(Boolean)[0];
          return (
            <TouchableOpacity
              style={{ width: cardWidth }} activeOpacity={0.8} accessibilityRole="button"
              onPress={() => navigation.navigate('ProjectDetail', { projectId: item.id })}
            >
              <View style={[styles.photoWrap, { height: cardWidth * 1.18 }]}>
                <CoverPhoto uri={getCoverUrl(item.project_photos)} />
                {item.status !== 'completed' && status && <Tag label={status.label} tone={status.tone} style={styles.statusTag} />}
              </View>
              <Text style={styles.cardTitle} numberOfLines={2}>{item.title}</Text>
              {!!detail && <Text style={styles.cardDetail} numberOfLines={1}>{detail}</Text>}
            </TouchableOpacity>
          );
        }}
      />

      <Sheet visible={activeModal === 'status'} title="Status" onClose={closeSheet}>
        {(Object.entries(STATUS_LABELS) as [StatusFilter, string][]).map(([value, label]) => (
          <OptionRow key={value} label={label} selected={filterStatus === value} onPress={() => { setFilterStatus(value); closeSheet(); }} />
        ))}
      </Sheet>
      <Sheet visible={activeModal === 'craft'} title="Craft" onClose={closeSheet}>
        <OptionRow label="Any craft" selected={!filterCraft} onPress={() => { setFilterCraft(null); closeSheet(); }} />
        {craftTypes.map((name) => (
          <OptionRow key={name} label={name} selected={filterCraft === name} onPress={() => { setFilterCraft(name); closeSheet(); }} />
        ))}
      </Sheet>
      <Sheet visible={activeModal === 'madeFor'} title="Made for" onClose={closeSheet}>
        <OptionRow label="Anyone" selected={!filterMadeFor} onPress={() => { setFilterMadeFor(null); closeSheet(); }} />
        {madeForValues.map((name) => (
          <OptionRow key={name} label={name} selected={filterMadeFor === name} onPress={() => { setFilterMadeFor(name); closeSheet(); }} />
        ))}
      </Sheet>

      <AddButton label="Add project" onPress={handleAddProject} />
    </View>
  );
}

function CoverPhoto({ uri }: { uri: string | null }) {
  if (uri) return <Image source={{ uri }} style={styles.photo} resizeMode="cover" />;
  return (
    <View style={[styles.photo, styles.noPhoto]}>
      <Image source={mascotIcon} style={styles.noPhotoMascot} resizeMode="contain" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 40 },
  sortText: { fontFamily: Fonts.bodyBold, fontSize: 15, color: Colors.onLavender },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: Space.sm, height: 46, paddingHorizontal: 14, marginTop: Space.sm, marginBottom: 2,
    borderRadius: Radius.pill, backgroundColor: '#FFFFFF80',
  },
  searchInput: { flex: 1, minWidth: 0, height: '100%', fontFamily: Fonts.body, fontSize: 16, color: Colors.onLavender },
  filters: { marginHorizontal: -GUTTER, marginBottom: Space.lg, flexGrow: 0 },
  filtersContent: { gap: Space.sm, paddingHorizontal: GUTTER },
  grid: { flexGrow: 1, paddingHorizontal: GUTTER, paddingTop: Space.md, paddingBottom: 100 },
  row: { gap: CARD_GAP, marginBottom: Space.xl },
  photoWrap: { borderRadius: Radius.lg, overflow: 'hidden', backgroundColor: Colors.surfaceElevated },
  photo: { width: '100%', height: '100%' },
  noPhoto: { alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryUltraLight },
  noPhotoMascot: { width: '46%', height: '46%', opacity: 0.55 },
  statusTag: { position: 'absolute', left: 10, bottom: 10 },
  cardTitle: { ...Typography.cardTitle, marginTop: 9 },
  cardDetail: { ...Typography.cardSubtitle, marginTop: 1 },
});
