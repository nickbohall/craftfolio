import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, SectionList, StyleSheet, RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Colors } from '../../constants/colors';
import { Fonts, GUTTER, Radius, Space, Typography } from '../../constants/typography';
import { AddButton, Chip, EmptyState, OptionRow, STATUS, Sheet, TabHeader } from '../../components/ui';
import { supabase } from '../../lib/supabase';
import { FREE_PROJECT_LIMIT } from '../../lib/plan';
import { listPeople, personKey } from '../../lib/people';
import { useAuth } from '../../hooks/useAuth';
import { usePremium } from '../../hooks/usePremium';
import { JournalSkeleton } from '../../components/SkeletonCards';
import { CardRow, YearHeading } from '../../components/journal/ProjectCard';
import { PROJECT_COLUMNS, groupByYear, matchesProject, projectYear, sortProjects } from '../../components/journal/projects';
import type { JournalProject } from '../../components/journal/projects';

const mascotHappy = require('../../../assets/images/mascot-happy.png');

type RootStackParamList = {
  Tabs: undefined;
  AddPhotos: undefined;
  ProjectDetail: { projectId: string };
  Upgrade: { reason?: 'limit' } | undefined;
};

type StatusFilter = 'all' | 'not_started' | 'in_progress' | 'completed' | 'abandoned';

type ActiveModal = 'status' | 'craft' | 'madeFor' | null;

const STATUS_LABELS: Record<StatusFilter, string> = {
  all: 'Any status',
  in_progress: STATUS.in_progress.label,
  completed: STATUS.completed.label,
  not_started: STATUS.not_started.label,
  abandoned: STATUS.abandoned.label,
};

export default function JournalScreen() {
  const { user } = useAuth();
  const { isPremium, loading: checkingPro, whenReady } = usePremium();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [projects, setProjects] = useState<JournalProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Search + filter + sort state
  const [sortNewestFirst, setSortNewestFirst] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<StatusFilter>('all');
  const [filterCraft, setFilterCraft] = useState<string | null>(null);
  const [filterPerson, setFilterPerson] = useState<string | null>(null); // a personKey
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);

  // Coming from a project just added: it has to be in the list, whatever was filtered before.
  const { params } = useRoute<RouteProp<{ Journal: { added?: string } | undefined }, 'Journal'>>();
  const added = params?.added;
  const clearFilters = () => { setFilterStatus('all'); setFilterCraft(null); setFilterPerson(null); setSearchQuery(''); };
  useEffect(() => { if (added) clearFilters(); }, [added]);

  async function handleAddProject() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const allowed = projects.length < FREE_PROJECT_LIMIT || (await whenReady());
    // The Pro check can take a moment; do nothing if they have moved on.
    if (navigation.isFocused()) {
      if (allowed) navigation.navigate('AddPhotos');
      else navigation.navigate('Upgrade', { reason: 'limit' });
    }
  }

  const latest = useRef(0);
  const fetchProjects = useCallback(async () => {
    if (!user) return;
    const request = ++latest.current;

    const { data, error } = await supabase
      .from('projects')
      .select(PROJECT_COLUMNS)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });

    if (request !== latest.current) return;
    // Keep what is already on screen when a refresh fails.
    setLoadFailed(!!error);
    if (data) setProjects(data as unknown as JournalProject[]);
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

  const people = useMemo(() => listPeople(projects.map((p) => p.made_for)), [projects]);
  const person = people.find((p) => p.key === filterPerson);
  const severalYears = useMemo(() => new Set(projects.map(projectYear)).size > 1, [projects]);

  // A filter whose last project was renamed or deleted no longer applies.
  if (filterCraft && !craftTypes.includes(filterCraft)) setFilterCraft(null);
  if (filterPerson && !person) setFilterPerson(null);

  const sections = useMemo(() => {
    const query = searchQuery.trim();
    const shown = projects.filter((p) =>
      (!query || matchesProject(p, query)) &&
      (filterStatus === 'all' || p.status === filterStatus) &&
      (!filterCraft || p.craft_types?.name === filterCraft) &&
      (!filterPerson || personKey(p.made_for) === filterPerson));
    return groupByYear(sortProjects(shown, sortNewestFirst));
  }, [projects, searchQuery, sortNewestFirst, filterStatus, filterCraft, filterPerson]);

  const openProject = useCallback((projectId: string) => navigation.navigate('ProjectDetail', { projectId }), [navigation]);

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
  const filtering = filterStatus !== 'all' || !!filterCraft || !!filterPerson || !!searchQuery.trim();
  const freeNote = isPremium || checkingPro || filtering || projects.length < FREE_PROJECT_LIMIT - 1 ? null
    : projects.length <= FREE_PROJECT_LIMIT ? `${projects.length} of ${FREE_PROJECT_LIMIT} free projects`
      : `You’ve filled your ${FREE_PROJECT_LIMIT} free projects`;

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

      <SectionList
        sections={sections}
        keyExtractor={(row) => row[0].id}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (severalYears ? <YearHeading year={section.year} /> : null)}
        renderItem={({ item }) => <CardRow projects={item} onPress={openProject} />}
        contentContainerStyle={styles.grid}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filters} contentContainerStyle={styles.filtersContent}>
            <Chip menu label={person ? `For ${person.name}` : 'Made for'} active={!!person} onPress={() => setActiveModal('madeFor')} />
            <Chip menu label={filterCraft ?? 'Craft'} active={!!filterCraft} onPress={() => setActiveModal('craft')} />
            <Chip menu label={filterStatus === 'all' ? 'Status' : STATUS_LABELS[filterStatus]} active={filterStatus !== 'all'} onPress={() => setActiveModal('status')} />
          </ScrollView>
        }
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
        ListEmptyComponent={
          <EmptyState title="Nothing matches" text="Try a different search or filter." action={filtering ? 'Clear filters' : undefined} onAction={clearFilters} />
        }
        ListFooterComponent={freeNote ? <Text style={styles.freeNote}>{freeNote}</Text> : null}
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
        <OptionRow label="Anyone" selected={!person} onPress={() => { setFilterPerson(null); closeSheet(); }} />
        {people.map((p) => (
          <OptionRow key={p.key} label={`${p.name} (${p.count})`} selected={filterPerson === p.key} onPress={() => { setFilterPerson(p.key); closeSheet(); }} />
        ))}
      </Sheet>

      <AddButton label="Add project" onPress={handleAddProject} />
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
  freeNote: { ...Typography.small, fontSize: 14, textAlign: 'center', marginTop: Space.xs },
});
