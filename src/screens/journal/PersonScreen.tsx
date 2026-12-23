import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Image, RefreshControl, SectionList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Colors } from '../../constants/colors';
import { Fonts, GUTTER, Space, Typography } from '../../constants/typography';
import { JournalSkeleton } from '../../components/SkeletonCards';
import { CardRow, YearHeading } from '../../components/journal/ProjectCard';
import { PROJECT_COLUMNS, groupByYear, projectYear, sortProjects } from '../../components/journal/projects';
import type { JournalProject } from '../../components/journal/projects';
import { EmptyState, IconButton, ScallopEdge } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { listPeople, personKey } from '../../lib/people';
import { supabase } from '../../lib/supabase';

const mascotHappy = require('../../../assets/images/mascot-happy.png');

type RootStackParamList = { Person: { name: string }; ProjectDetail: { projectId: string } };

/** "7 things since 2023", or "3 things in 2026" when they are all from one year. */
function summary(projects: JournalProject[]): string {
  const years = projects.map(projectYear).sort();
  const first = years[0];
  return `${projects.length} ${projects.length === 1 ? 'thing' : 'things'} ${first === years[years.length - 1] ? 'in' : 'since'} ${first}`;
}

/** Everything made for one person. */
export default function PersonScreen({ route, navigation }: NativeStackScreenProps<RootStackParamList, 'Person'>) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const key = personKey(route.params.name);
  const [projects, setProjects] = useState<JournalProject[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const latest = useRef(0);
  const load = useCallback(async () => {
    if (!user) return;
    const request = ++latest.current;
    // Names are typed by hand, so they are matched here rather than in the query.
    const { data, error } = await supabase.from('projects').select(PROJECT_COLUMNS).eq('user_id', user.id).not('made_for', 'is', null);
    if (request !== latest.current) return;
    setFailed(!!error);
    if (data) setProjects(sortProjects((data as unknown as JournalProject[]).filter((p) => personKey(p.made_for) === key)));
    setRefreshing(false);
  }, [user, key]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const sections = useMemo(() => groupByYear(projects ?? []), [projects]);
  const name = listPeople((projects ?? []).map((p) => p.made_for))[0]?.name ?? route.params.name.trim();
  const openProject = useCallback((projectId: string) => navigation.navigate('ProjectDetail', { projectId }), [navigation]);

  return (
    <View style={styles.container}>
      <View style={styles.headerWrap}>
        <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 4 }]}>
          <IconButton icon="chevron-back" label="Back" onPress={() => navigation.goBack()} color={Colors.onLavender} size={24} style={styles.back} />
          <View style={styles.words}>
            <Text style={styles.title} numberOfLines={3} accessibilityRole="header">Made for {name}</Text>
            {!!projects?.length && <Text style={styles.count}>{summary(projects)}</Text>}
          </View>
          <Image source={mascotHappy} style={styles.mascot} resizeMode="contain" accessibilityElementsHidden importantForAccessibility="no" />
        </View>
        <ScallopEdge />
      </View>

      {!projects && failed ? (
        <EmptyState
          title="Couldn’t load these" text="Check your connection. Your projects are safe." action="Try again"
          onAction={() => { setFailed(false); load(); }}
        />
      ) : !projects ? <JournalSkeleton /> : projects.length === 0 ? (
        <EmptyState
          title={`Nothing here for ${name}`} text="Projects you make for them will show up here." action="Back to journal"
          onAction={() => navigation.popToTop()}
        />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(row) => row[0].id}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={{ paddingHorizontal: GUTTER, paddingTop: Space.lg, paddingBottom: insets.bottom + Space.xxl }}
          renderSectionHeader={({ section }) => (sections.length > 1 ? <YearHeading year={section.year} /> : null)}
          renderItem={({ item }) => <CardRow projects={item} onPress={openProject} hidePerson />}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={Colors.primary} colors={[Colors.primary]} />}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  headerWrap: { zIndex: 1 },
  header: { backgroundColor: Colors.primaryLight, paddingHorizontal: GUTTER, paddingBottom: Space.md, overflow: 'hidden' },
  back: { width: 44, height: 44, marginLeft: -12 },
  words: { marginTop: Space.xs, marginRight: 94, minHeight: 66 },
  title: { ...Typography.pageTitle, color: Colors.onLavender },
  count: { fontFamily: Fonts.bodyMedium, fontSize: 16, lineHeight: 22, color: Colors.onLavender, marginTop: 3 },
  // The picture has a margin below the chin, so this rests it on the edge.
  mascot: { position: 'absolute', right: GUTTER - 6, bottom: -12, width: 100, height: 100 },
});
