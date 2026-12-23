import React, { useEffect, useRef } from 'react';
import { Animated, StyleProp, StyleSheet, View, ViewStyle, useWindowDimensions } from 'react-native';
import { Colors } from '../constants/colors';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { GUTTER, Radius, Space } from '../constants/typography';

const CARD_GAP = 14;

function PulseBox({ style }: { style: StyleProp<ViewStyle> }) {
  const opacity = useRef(new Animated.Value(0.5)).current;
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.5, duration: 800, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [reduced]);
  return <Animated.View style={[styles.box, style, { opacity }]} />;
}

/** The Journal's photo grid while it loads. */
export function JournalSkeleton() {
  const { width } = useWindowDimensions();
  const cardWidth = (width - GUTTER * 2 - CARD_GAP) / 2;
  return (
    <View style={styles.grid}>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <View key={i} style={{ width: cardWidth }}>
          <PulseBox style={{ height: cardWidth * 1.18, borderRadius: Radius.lg }} />
          <PulseBox style={styles.title} />
          <PulseBox style={styles.subtitle} />
        </View>
      ))}
    </View>
  );
}

/** The stash's rows while they load. */
export function MaterialsSkeleton() {
  return (
    <View style={styles.rows}>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <View key={i} style={styles.row}>
          <View style={styles.words}>
            <PulseBox style={styles.title} />
            <PulseBox style={styles.subtitle} />
          </View>
          <PulseBox style={styles.amount} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: Colors.surfaceElevated },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: CARD_GAP, rowGap: Space.xl, paddingHorizontal: GUTTER, paddingTop: Space.xl },
  title: { height: 15, width: '70%', borderRadius: 7, marginTop: 10 },
  subtitle: { height: 12, width: '45%', borderRadius: 6, marginTop: 7 },
  rows: { paddingHorizontal: GUTTER, paddingTop: Space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: Space.lg, paddingBottom: Space.lg, borderBottomWidth: 1, borderBottomColor: Colors.border },
  words: { flex: 1 },
  amount: { width: 70, height: 20, borderRadius: 10, marginTop: 10 },
});
