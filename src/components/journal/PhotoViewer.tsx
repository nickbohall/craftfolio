import React, { useEffect, useState } from 'react';
import { FlatList, Image, Modal, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../constants/colors';
import { Fonts, GUTTER } from '../../constants/typography';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { IconButton } from '../ui';

/** Whole photos on a dark page: swipe between them, pinch to look closer. `start` is null while closed. */
export function PhotoViewer({ photos, title, start, onClose }: {
  photos: { id: string; storage_url: string }[]; title: string; start: number | null; onClose: (index: number) => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  useEffect(() => { if (start != null) setIndex(start); }, [start]);
  const close = () => onClose(index);

  return (
    <Modal visible={start != null} animationType={reduced ? 'none' : 'fade'} onRequestClose={close} supportedOrientations={['portrait', 'landscape']}>
      <StatusBar style="light" />
      <View style={styles.page}>
        <FlatList
          data={photos} keyExtractor={(photo) => photo.id} horizontal pagingEnabled showsHorizontalScrollIndicator={false}
          initialScrollIndex={start ?? 0} getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onScroll={(e) => setIndex(Math.max(0, Math.min(photos.length - 1, Math.round(e.nativeEvent.contentOffset.x / width))))} scrollEventThrottle={16}
          renderItem={({ item, index: i }) => (
            <ScrollView
              style={{ width, height }} contentContainerStyle={{ width, height }} maximumZoomScale={4} minimumZoomScale={1} bouncesZoom centerContent
              showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}
            >
              <Image
                source={{ uri: item.storage_url }} style={{ width, height }} resizeMode="contain" accessible accessibilityRole="image"
                accessibilityLabel={`${title}, photo ${i + 1} of ${photos.length}`}
              />
            </ScrollView>
          )}
        />
        <View style={[styles.top, { top: Math.max(insets.top, 12) + 4 }]} pointerEvents="box-none">
          <IconButton icon="close" label="Close" onPress={close} color={Colors.white} size={26} style={[styles.close, styles.closeButton]} />
          {photos.length > 1 && <Text style={styles.count} accessibilityLiveRegion="polite">{index + 1} of {photos.length}</Text>}
          <View style={styles.close} pointerEvents="none" importantForAccessibility="no" />
        </View>
      </View>
    </Modal>
  );
}

const DARK = '#33231B';
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: DARK },
  top: { position: 'absolute', left: GUTTER - 8, right: GUTTER - 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  close: { width: 44, height: 44, borderRadius: 22 },
  closeButton: { backgroundColor: `${DARK}B3` },
  count: { fontFamily: Fonts.bodyBold, fontSize: 16, lineHeight: 22, color: Colors.white, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 15, overflow: 'hidden', backgroundColor: `${DARK}B3` },
});
