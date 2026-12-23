import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { PhotoGrid, newPhoto, type GridPhoto } from '../../components/project/PhotoGrid';
import { removeNamedPhotoFiles, removePhotoFiles } from '../../components/project/photoFiles';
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
const COLUMNS = 'id, storage_url, is_cover, sort_order';
const toPhoto = (row: Row): Photo => ({ key: row.id, uri: row.storage_url, row });
const keysOf = (photos: { key: string }[]) => photos.map((p) => p.key).join();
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
  // New photos that may have reached the server without our hearing back: only the file, or the photo itself.
  const unsure = useRef(new Map<string, 'file' | 'photo'>());

  const dirty = removed.length > 0 || keysOf(photos) !== savedOrder;
  const allowNavigation = useUnsavedChanges(dirty, saving);

  const fetchRows = useCallback(async (): Promise<Row[] | null> => {
    const { data } = await table().select(COLUMNS).eq('project_id', projectId).order('sort_order');
    return data && [...data].sort((a, b) => Number(b.is_cover) - Number(a.is_cover) || a.sort_order - b.sort_order);
  }, [projectId]);
  const load = useCallback(async () => {
    setLoaded('loading');
    const rows = await fetchRows();
    if (!rows) {
      setLoaded('failed');
      return;
    }
    setPhotos(rows.map(toPhoto));
    setSavedOrder(rows.map((row) => row.id).join());
    setLoaded('ready');
  }, [fetchRows]);
  useEffect(() => { load(); }, [load]);

  // Leaving without a photo that may have been added after all: take it back out.
  const userId = user?.id;
  useEffect(() => {
    const left = unsure.current;
    return () => {
      if (!userId || !left.size) return;
      (async () => {
        const ids = [...left.keys()];
        const maybeAdded = ids.filter((id) => left.get(id) === 'photo');
        const { error } = maybeAdded.length ? await table().delete().in('id', maybeAdded) : { error: null };
        await removeNamedPhotoFiles(userId, error ? ids.filter((id) => left.get(id) === 'file') : ids);
        if (error) Alert.alert('A photo may have been added', 'The connection dropped before we could check. Open the project to see, and remove it there if you don’t want it.');
      })();
    };
  }, [userId]);

  function change(update: (photos: Photo[]) => Photo[]) {
    const next = update(photos);
    const gone = photos.flatMap((p) => (p.row && !next.includes(p) ? [p.row] : []));
    if (gone.length) setRemoved((prev) => [...prev, ...gone]);
    setPhotos(next);
  }

  /** Uploads one photo and adds its row. Both use the photo's own id, so trying again can't add it twice. */
  async function addPhoto({ key: id, uri }: Photo, sortOrder: number, owner: string): Promise<Row | null> {
    if (!unsure.current.has(id)) unsure.current.set(id, 'file');
    const url = await uploadProjectPhoto(uri, owner, id).catch(() => null);
    if (!url) return null;
    unsure.current.set(id, 'photo');
    const { data, error } = await table()
      .insert({ id, project_id: projectId, storage_url: url, is_cover: false, sort_order: sortOrder })
      .select(COLUMNS).single();
    let row: Row | null = data;
    // An earlier try did add it. Its place may be an old one, so -1 makes sure the order is saved again.
    if (error?.code === '23505') row = { id, storage_url: url, is_cover: false, sort_order: -1 };
    else if (error) {
      const check = error.code ? { data: null, error: null } : await table().select(COLUMNS).eq('id', id).maybeSingle();
      if (check.error) return null; // It may be there, so keep the file.
      row = check.data;
      if (!row) await removePhotoFiles([url]);
    }
    unsure.current.delete(id);
    return row;
  }

  /** Makes one saved photo the only cover. */
  async function setCover(id: string): Promise<'done' | 'failed' | 'gone'> {
    const on = await table().update({ is_cover: true }).eq('id', id).select('id');
    if (on.error) return 'failed';
    if (!on.data.length) return 'gone';
    const off = await table().update({ is_cover: false }).eq('project_id', projectId).neq('id', id);
    if (!off.error) return 'done';
    await table().update({ is_cover: false }).eq('id', id); // back to the old cover, not two
    return 'failed';
  }

  /** Another device deleted a photo shown here. Shows what is really there, keeping what was changed on this screen. */
  async function catchUp(next: Photo[]): Promise<boolean> {
    const rows = await fetchRows();
    if (!rows) return false;
    const current = new Map(rows.map((row) => [row.id, row]));
    const known = new Set([...next, ...removed.map(toPhoto)].map((p) => p.key));
    const merged = [
      ...next.flatMap((p) => (!p.row ? [p] : current.has(p.key) ? [{ ...p, row: current.get(p.key) }] : [])),
      ...rows.filter((row) => !known.has(row.id)).map(toPhoto),
    ];
    setPhotos(merged);
    setRemoved(removed.flatMap((r) => current.get(r.id) ?? []));
    // Without a cover there is something left to save, even if the order is right.
    setSavedOrder(rows.length && !rows[0].is_cover ? '' : rows.map((row) => row.id).join());
    Alert.alert('A photo is no longer there', `It was deleted on another device. ${merged.length ? 'Check your photos, then tap Save again.' : 'This project has no photos now.'}`);
    return true;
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
      if (!p.row) p.row = (await addPhoto(p, i, user.id)) ?? undefined;
      p.unsaved = !p.row;
    }
    const notAdded = next.filter((p) => !p.row).length;

    // 2. The cover, before removing anything, so there is always one.
    const kept = next.flatMap((p, i) => (p.row ? [{ row: p.row, i }] : []));
    let ordered = true;
    let gone = false;
    let stillCover: string | undefined; // a removed photo that has to stay for now
    const cover = kept[0]?.row;
    const covers = [...kept.map((k) => k.row), ...removed].filter((r) => r.is_cover);
    if (cover && (covers.length !== 1 || covers[0] !== cover)) {
      const result = await setCover(cover.id);
      gone = result === 'gone';
      if (result === 'done') {
        [...kept.map((k) => k.row), ...removed].forEach((r) => { r.is_cover = r === cover; });
      } else {
        ordered = false;
        stillCover = covers[0]?.id;
      }
    }

    // 3. The order.
    for (const { row, i } of gone ? [] : kept) {
      if (row.sort_order === i) continue;
      const { data, error } = await table().update({ sort_order: i }).eq('id', row.id).select('id');
      if (error) ordered = false;
      else if (!data.length) gone = true;
      else row.sort_order = i;
    }
    if (gone && (await catchUp(next))) {
      busy.current = false;
      setSaving(false);
      return;
    }
    if (gone) ordered = false;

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
    if (ordered) setSavedOrder(keysOf(next.filter((p) => p.row)));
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
          onAdd={(uris) => setPhotos((prev) => [...prev, ...uris.map(newPhoto)])}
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
