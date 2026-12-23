import React, { memo, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Colors } from '../../constants/colors';
import { GUTTER, Radius, Space, Typography } from '../../constants/typography';
import { GiftTagSmall, STATUS, Tag } from '../ui';
import { StitchCover } from './StitchCover';
import { coverUrl, projectYear } from './projects';
import type { JournalProject } from './projects';

export const CARD_GAP = 14;

/** One project: its photo, name, and who it was for. On a person's page, `hidePerson` shows the craft instead. */
export const ProjectCard = memo(function ProjectCard({ project: p, width, onPress, hidePerson }: {
  project: JournalProject; width: number; onPress: (id: string) => void; hidePerson?: boolean;
}) {
  const person = p.made_for?.trim();
  const status = STATUS[p.status];
  const craft = p.craft_types?.name;
  const height = Math.round(width * 1.18);
  const uri = coverUrl(p);
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <TouchableOpacity
      style={{ width }} activeOpacity={0.8} onPress={() => onPress(p.id)} accessibilityRole="button"
      accessibilityLabel={[p.title, person && `made for ${person}`, status?.label.toLowerCase(), projectYear(p)].filter(Boolean).join(', ')}
    >
      <View style={[styles.photo, { height }]}>
        {uri && uri !== broken
          ? <Image source={{ uri }} style={styles.image} resizeMode="cover" onError={() => setBroken(uri)} />
          : <StitchCover craft={craft} width={width} height={height} />}
        {p.status !== 'completed' && status && <Tag label={status.label} tone={status.tone} style={styles.status} />}
      </View>
      <Text style={styles.title} numberOfLines={2}>{p.title}</Text>
      {person && !hidePerson ? <GiftTagSmall name={person} style={styles.tag} /> : !!craft && <Text style={styles.craft} numberOfLines={1}>{craft}</Text>}
    </TouchableOpacity>
  );
});

/** Two cards side by side. */
export function CardRow({ projects, onPress, hidePerson }: { projects: JournalProject[]; onPress: (id: string) => void; hidePerson?: boolean }) {
  const { width } = useWindowDimensions();
  const cardWidth = (width - GUTTER * 2 - CARD_GAP) / 2;
  return (
    <View style={styles.row}>
      {projects.map((p) => <ProjectCard key={p.id} project={p} width={cardWidth} onPress={onPress} hidePerson={hidePerson} />)}
    </View>
  );
}

export function YearHeading({ year }: { year: string }) {
  return <Text style={styles.year} accessibilityRole="header">{year}</Text>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: CARD_GAP, marginBottom: Space.xl + 2 },
  year: { ...Typography.sectionTitle, color: Colors.textSecondary, marginTop: Space.xs, marginBottom: Space.md },
  photo: { borderRadius: Radius.lg, overflow: 'hidden', backgroundColor: Colors.surfaceElevated },
  image: { width: '100%', height: '100%' },
  status: { position: 'absolute', left: 10, bottom: 10 },
  title: { ...Typography.cardTitle, marginTop: 9 },
  tag: { marginTop: 5 },
  craft: { ...Typography.cardSubtitle, marginTop: 1 },
});
