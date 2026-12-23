import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { PhotoGrid, newPhotoKey, type GridPhoto } from '../../components/project/PhotoGrid';
import { removePhotoFiles } from '../../components/project/photoFiles';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { EmptyState, NavAction, NavBar } from '../../components/ui';
import { Colors } from '../../constants/colors';
import { useAuth } from '../../hooks/useAuth';
import { supabase, uploadProjectPhoto } from '../../lib/supabase';

type RootStackParamList = { EditPhotos: { projectId: string } };
type Props = NativeStackScreenProps<RootStackParamList, 'EditPhotos'>;

/** A project_photos row as the database has it. */
type Row = { id: string; storage_url: string; is_cover: boolean; sort_order: number };
/** `row` is missing until the photo has been saved. */
type Photo = GridPhoto & { row?: Row };

const table = () => supabase.from('project_photos');
const plural = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

export default function EditPhotosScreen({ route, navigation }: Props) {
  const { projectId } = route.params;
  const { user } = useAuth();
  const [loaded, setLoaded] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [removed, setRemoved] = useState<Row[]>([]);
  const [savedOrder, setSavedOrder] = useState(''); // photo keys, in the order last loaded or saved
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);

  const dirty = removed.length > 0 || photos.map((p) => p.key).join() !== savedOrder;
  const allowNavigation = useUnsavedChanges(dirty, saving);

  const load = useCallback(async () => {
    setLoaded('loading');
    const { data } = await table().select('id, storage_url, is_cover, sort_order').eq('project_id', projectId).order('sort_order');
    if (!data) {
      setLoaded('failed');
      return;
    }
    const rows = [...data].sort((a, b) => Number(b.is_cover) - Number(a.is_cover) || a.sort_order - b.sort_order);
    setPhotos(rows.map((row) => ({ key: row.id, uri: row.storage_url, row })));
    setSavedOrder(rows.map((row) => row.id).join());
    setLoaded('ready');
  }, [projectId]);
  useEffect(() => { load(); }, [load]);

  function change(update: (photos: Photo[]) => Photo[]) {
    const next = update(photos);
    const gone = photos.flatMap((p) => (p.row && !next.includes(p) ? [p.row] : []));
    if (gone.length) setRemoved((prev) => [...prev, ...gone]);
    setPhotos(next);
  }

  /** Uploads one photo and adds its row, leaving nothing behind if that fails. */
  async function addPhoto(uri: string, sortOrder: number, userId: string): Promise<Row | null> {
    const url = await uploadProjectPhoto(uri, userId).catch(() => null);
    if (!url) return null;
    const { data, error } = await table()
      .insert({ project_id: projectId, storage_url: url, is_cover: false, sort_order: sortOrder })
      .select('id, storage_url, is_cover, sort_order').single();
    if (data) return data;
    // If only the reply was lost, the row is there after all. Keep the file unless the row is surely gone.
    const undo = await table().delete().eq('project_id', projectId).eq('storage_url', url);
    if (error?.code || !undo.error) await removePhotoFiles([url]);
    return null;
  }

  /** Makes one saved photo the only cover. */
  async function setCover(id: string): Promise<boolean> {
    const on = await table().update({ is_cover: true }).eq('id', id).select('id');
    if (on.error || !on.data.length) return false;
    const off = await table().update({ is_cover: false }).eq('project_id', projectId).neq('id', id);
    if (!off.error) return true;
    await table().update({ is_cover: false }).eq('id', id); // back to the old cover, not two
    return false;
  }

  async function save() {
    if (busy.current) return;
    if (!dirty) {
      navigation.goBack();
      return;
    }
    if (!user) {
      Alert.alert('Your photos weren’t saved', 'You’re signed out. Sign in and try again.');
      return;
    }
    busy.current = true;
    setSaving(true);

    // 1. New photos.
    const next = photos.map((p) => ({ ...p }));
    for (const [i, p] of next.entries()) {
      if (!p.row) p.row = (await addPhoto(p.uri, i, user.id)) ?? undefined;
      p.unsaved = !p.row;
    }
    const notAdded = next.filter((p) => !p.row).length;

    // 2. The cover, before removing anything, so there is always one.
    const kept = next.flatMap((p, i) => (p.row ? [{ row: p.row, i }] : []));
    let ordered = true;
    let stillCover: string | undefined; // a removed photo that has to stay for now
    const cover = kept[0]?.row;
    const covers = [...kept.map((k) => k.row), ...removed].filter((r) => r.is_cover);
    if (cover && (covers.length !== 1 || covers[0] !== cover)) {
      if (await setCover(cover.id)) {
        [...kept.map((k) => k.row), ...removed].forEach((r) => { r.is_cover = r === cover; });
      } else {
        ordered = false;
        stillCover = covers[0]?.id;
      }
    }

    // 3. The order.
    for (const { row, i } of kept) {
      if (row.sort_order === i) continue;
      const { error } = await table().update({ sort_order: i }).eq('id', row.id);
      if (error) ordered = false;
      else row.sort_order = i;
    }

    // 4. Removed photos. If every replacement failed, keep the old ones until one works.
    // The cover goes last, so photos that can't be removed yet keep it.
    const notRemoved: Row[] = [];
    for (const row of [...removed].sort((a, b) => Number(a.is_cover) - Number(b.is_cover))) {
      const wait = row.id === stillCover || (!cover && (notAdded > 0 || (row.is_cover && notRemoved.length > 0)));
      const { error } = wait ? { error: true } : await table().delete().eq('id', row.id);
      if (error) notRemoved.push(row);
      else await removePhotoFiles([row.storage_url]);
    }

    if (!notAdded && !notRemoved.length && ordered) {
      allowNavigation();
      navigation.goBack();
      return;
    }
    setPhotos(next);
    setRemoved(notRemoved);
    if (ordered) setSavedOrder(next.filter((p) => p.row).map((p) => p.key).join());
    busy.current = false;
    setSaving(false);
    Alert.alert('Some changes weren’t saved', [
      notAdded && `${plural(notAdded, 'One photo wasn’t', 'photos weren’t')} added. Photos must be under 10 MB.`,
      notRemoved.length && `${plural(notRemoved.length, 'One photo wasn’t', 'photos weren’t')} removed.`,
      !ordered && 'The new order wasn’t saved.',
      'Check your connection, then tap Save to try again.',
    ].filter(Boolean).join(' '));
  }

  return (
    <View style={styles.container}>
      <NavBar
        title="Edit photos"
        left={<NavAction label="Cancel" onPress={() => navigation.goBack()} disabled={saving} />}
        right={loaded === 'ready' && <NavAction label={saving ? 'Saving…' : 'Save'} strong onPress={save} disabled={saving} />}
      />
      {loaded === 'ready' && (
        <PhotoGrid
          photos={photos} onChange={change} disabled={saving}
          onAdd={(uris) => setPhotos((prev) => [...prev, ...uris.map((uri) => ({ key: newPhotoKey(), uri }))])}
        />
      )}
      {loaded === 'loading' && <ActivityIndicator size="large" color={Colors.primary} style={styles.loading} />}
      {loaded === 'failed' && <EmptyState title="Your photos didn’t load" text="They’re safe. Check your connection and try again." action="Try again" onAction={load} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  loading: { flex: 1 },
});
