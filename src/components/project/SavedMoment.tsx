import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Image, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../constants/colors';
import { GUTTER, Radius, Space, Typography } from '../../constants/typography';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Button, GiftTag } from '../ui';

const mascotHappy = require('../../../assets/images/mascot-happy.png');

export type SavedProject = { title: string; madeFor: string | null; cover: string | null };

/** The gift tag, swinging once from its string as it settles. */
function SwingingTag({ name }: { name: string }) {
  const reduced = useReducedMotion();
  const swing = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    // The wait lets the photo appear, and the phone's motion setting arrive, first.
    const move = Animated.timing(swing, { toValue: 1, duration: 250, delay: 400, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    move.start();
    return () => { move.stop(); swing.setValue(0); };
  }, [reduced, swing]);
  const rotate = swing.interpolate({ inputRange: [0, 0.35, 0.75, 1], outputRange: ['0deg', '7deg', '-2deg', '0deg'] });
  return (
    <Animated.View testID="saved-tag" style={[styles.swing, { transform: [{ rotate }] }]}>
      <GiftTag name={name} style={styles.tag} />
    </Animated.View>
  );
}

/** Right after a new project is saved: what they made, with its tag tied on. */
export function SavedMoment({ project, note, onAddMaterials, onDone }: { project: SavedProject; note?: string | null; onAddMaterials: () => void; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { title, madeFor, cover } = project;
  const tall = Math.max(150, Math.min(height * (height < 640 ? 0.35 : 0.46), 420));
  const wide = Math.min(width - GUTTER * 2 - 16, Math.max(tall * 0.86, 280)); // wide enough for a name on the tag
  const mascot = Math.max(120, Math.min(height * 0.28, 210));
  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingTop: Math.max(insets.top, 12) + Space.lg, paddingBottom: insets.bottom + Space.xl }]}
    >
      {cover ? (
        <View style={{ width: wide }}>
          <Image source={{ uri: cover }} style={[styles.photo, { height: tall }]} accessibilityLabel={`Cover photo of ${title}`} />
          {!!madeFor && (
            <View style={styles.tied}>
              <View style={styles.twine} />
              <SwingingTag name={madeFor} />
            </View>
          )}
        </View>
      ) : (
        <>
          <Image source={mascotHappy} style={{ width: mascot, height: mascot }} resizeMode="contain" />
          {!!madeFor && <View style={styles.untied}><SwingingTag name={madeFor} /></View>}
        </>
      )}
      <Text style={styles.title} accessibilityRole="header" numberOfLines={3}>{title}</Text>
      <Text style={styles.text}>It’s in your journal now.</Text>
      {!!note && <Text style={styles.text}>{note}</Text>}
      <Button label="Add what you used" onPress={onAddMaterials} style={styles.first} />
      <Button label="See it in my journal" kind="quiet" onPress={onDone} style={styles.button} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: GUTTER },
  photo: { width: '100%', borderRadius: Radius.lg, backgroundColor: Colors.surfaceElevated },
  // Twine goes around the photo like a parcel, and the tag's own string starts where it meets the left edge.
  // A long name may run a little past the right edge.
  tied: { position: 'absolute', left: 0, right: -Space.lg, bottom: 22, justifyContent: 'center' },
  twine: { position: 'absolute', left: 0, right: Space.lg, height: 2, marginTop: -8, top: '50%', backgroundColor: Colors.warning },
  untied: { maxWidth: '100%', marginTop: Space.md },
  swing: { transformOrigin: '0% 50%' },
  tag: { marginLeft: GUTTER },
  title: { ...Typography.pageTitle, textAlign: 'center', marginTop: Space.xl },
  text: { ...Typography.body, color: Colors.textSecondary, textAlign: 'center', marginTop: Space.xs },
  first: { width: '100%', maxWidth: 340, marginTop: Space.xl },
  button: { width: '100%', maxWidth: 340, marginTop: Space.md },
});
