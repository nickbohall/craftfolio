import React, { useState } from 'react';
import { ActionSheetIOS, Alert, Image, Platform, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../constants/colors';
import { Fonts, GUTTER, Radius, Space, Typography } from '../../constants/typography';
import { Button, Sheet, Tag } from '../ui';

/** A photo in the grid. If it can't be loaded it says so, so it can still be moved or removed. */
function Tile({ uri }: { uri: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <Image source={{ uri }} style={styles.photo} onLoad={() => setFailed(false)} onError={() => setFailed(true)} />
      {failed && <View style={styles.failed} pointerEvents="none"><Text style={styles.failedText}>Didn’t load</Text></View>}
    </>
  );
}

const mascot = require('../../../assets/images/mascot-icon.png');
const GAP = 10;

/** `key` is the photo's id in the database. A new photo gets one when it is picked and keeps it on every try. */
export type GridPhoto = { key: string; uri: string; unsaved?: boolean };
type Props<T extends GridPhoto> = {
  photos: T[];
  onChange: (update: (photos: T[]) => T[]) => void;
  onAdd: (uris: string[]) => void;
  disabled?: boolean;
  /** Shown under the buttons while there are no photos. */
  emptyAction?: React.ReactNode;
};

export const newPhoto = (uri: string): GridPhoto => ({ key: Crypto.randomUUID(), uri });

/** The photos of a project: cover first and large. Tapping one opens its actions. */
export function PhotoGrid<T extends GridPhoto>({ photos, onChange, onAdd, disabled, emptyAction }: Props<T>) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  // Looked up by key, so a removed photo can never stay picked.
  const picked = photos.findIndex((p) => p.key === pickedKey);
  const tile = Math.floor((width - GUTTER * 2 - GAP * 2) / 3);

  async function choose(from: 'camera' | 'library') {
    try {
      if (from === 'camera') {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Camera is off', 'Allow camera access for Craftfolio in your phone’s settings to take photos.');
          return;
        }
      }
      const result = from === 'camera'
        ? await ImagePicker.launchCameraAsync({ quality: 0.8 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, quality: 0.8 });
      if (!result.canceled) onAdd(result.assets.map((a) => a.uri));
    } catch {
      Alert.alert(from === 'camera' ? 'Couldn’t open the camera' : 'Couldn’t open your photos', 'Please try again.');
    }
  }

  function showAddOptions() {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ options: ['Take photo', 'Choose from library', 'Cancel'], cancelButtonIndex: 2 }, (i) => {
        if (i === 0) choose('camera');
        else if (i === 1) choose('library');
      });
    } else {
      Alert.alert('Add photos', undefined, [
        { text: 'Take photo', onPress: () => choose('camera') },
        { text: 'Choose from library', onPress: () => choose('library') },
        { text: 'Cancel', style: 'cancel' },
      ], { cancelable: true });
    }
  }

  function moveTo(target: number) {
    onChange((prev) => {
      const from = prev.findIndex((p) => p.key === pickedKey);
      if (from < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      next.splice(target, 0, ...next.splice(from, 1));
      return next;
    });
  }

  function remove() {
    onChange((prev) => prev.filter((p) => p.key !== pickedKey));
    setOpen(false);
  }

  if (photos.length === 0) {
    return (
      <ScrollView contentContainerStyle={[styles.empty, { paddingBottom: insets.bottom + Space.xxl }]}>
        <Image source={mascot} style={[styles.mascot, height < 640 && styles.mascotSmall]} resizeMode="contain" />
        <Text style={styles.emptyTitle}>Add some photos</Text>
        <Text style={styles.emptyText}>The first photo is the cover. You can add more, or change them, any time.</Text>
        <Button label="Choose from library" icon="images-outline" onPress={() => choose('library')} disabled={disabled} style={styles.emptyButton} />
        <Button label="Take photo" icon="camera-outline" kind="quiet" onPress={() => choose('camera')} disabled={disabled} style={styles.emptyButton} />
        {emptyAction}
      </ScrollView>
    );
  }

  return (
    <>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Space.xxl }]}>
        <Text style={styles.hint}>Tap a photo to move it, remove it or make it the cover.</Text>
        <View style={[styles.grid, disabled && styles.disabled]}>
          {photos.map((photo, i) => (
            <Pressable
              key={photo.key} onPress={() => { setPickedKey(photo.key); setOpen(true); }} disabled={disabled}
              accessibilityRole="button" accessibilityState={{ selected: open && i === picked, disabled: !!disabled }}
              accessibilityLabel={`${i === 0 ? 'Cover photo' : 'Photo'}, ${i + 1} of ${photos.length}${photo.unsaved ? ', not saved yet' : ''}`}
              accessibilityHint="Opens options to move or remove it"
              style={i === 0 ? [styles.cover, { maxHeight: height * 0.5 }] : { width: tile, height: tile }}
            >
              <Tile uri={photo.uri} />
              {open && i === picked && <View style={styles.picked} />}
              {i === 0 && <Tag label="Cover" tone="brand" style={styles.tag} />}
              {photo.unsaved && <Tag label="Not saved" tone="warning" style={i === 0 ? styles.tagRight : styles.tag} />}
            </Pressable>
          ))}
          <TouchableOpacity
            style={[styles.add, { width: tile, height: tile }]} onPress={showAddOptions} disabled={disabled}
            accessibilityRole="button" accessibilityLabel="Add photos"
          >
            <Ionicons name="add" size={28} color={Colors.primary} />
            <Text style={styles.addText}>Add</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <Sheet visible={open && picked >= 0} title={picked > 0 ? `Photo ${picked + 1} of ${photos.length}` : picked === 0 ? 'Cover photo' : 'Photo'} onClose={() => setOpen(false)}>
        {picked >= 0 && (
          <View style={styles.actions}>
            <Image source={{ uri: photos[picked].uri }} style={styles.preview} accessibilityLabel="The photo you picked" />
            <Button label="Make cover" icon="star-outline" kind="quiet" disabled={picked === 0} onPress={() => { moveTo(0); setOpen(false); }} />
            <View style={styles.moves}>
              <Button label="Move earlier" kind="outline" disabled={picked === 0} onPress={() => moveTo(picked - 1)} style={styles.move} />
              <Button label="Move later" kind="outline" disabled={picked === photos.length - 1} onPress={() => moveTo(picked + 1)} style={styles.move} />
            </View>
            <Button label="Remove photo" kind="danger" onPress={remove} />
          </View>
        )}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  empty: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: GUTTER + 12, paddingTop: Space.lg },
  mascot: { width: 132, height: 132, alignSelf: 'center', marginBottom: Space.md },
  mascotSmall: { width: 96, height: 96 },
  emptyTitle: { ...Typography.sectionTitle, fontSize: 23, lineHeight: 29, textAlign: 'center' },
  emptyText: { ...Typography.body, color: Colors.textSecondary, textAlign: 'center', marginTop: 6, marginBottom: Space.xl },
  emptyButton: { alignSelf: 'center', width: '100%', maxWidth: 340, marginBottom: Space.md },

  content: { paddingHorizontal: GUTTER, paddingTop: Space.xs },
  hint: { ...Typography.body, color: Colors.textSecondary, marginBottom: Space.lg },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  disabled: { opacity: 0.6 },
  cover: { width: '100%', aspectRatio: 4 / 3 },
  photo: { width: '100%', height: '100%', borderRadius: Radius.md, backgroundColor: Colors.surfaceElevated },
  failed: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  failedText: { fontFamily: Fonts.bodyBold, fontSize: 14, color: Colors.primary },
  picked: { ...StyleSheet.absoluteFillObject, borderRadius: Radius.md, borderWidth: 4, borderColor: Colors.primary },
  tag: { position: 'absolute', left: 8, bottom: 8 },
  tagRight: { position: 'absolute', right: 8, bottom: 8 },
  add: { alignItems: 'center', justifyContent: 'center', borderRadius: Radius.md, backgroundColor: Colors.primaryUltraLight },
  addText: { fontFamily: Fonts.bodyBold, fontSize: 14, color: Colors.primary },

  actions: { gap: Space.md },
  preview: { width: 112, height: 112, alignSelf: 'center', borderRadius: Radius.md, backgroundColor: Colors.surfaceElevated },
  moves: { flexDirection: 'row', gap: Space.md },
  move: { flex: 1, paddingHorizontal: 6 },
});
