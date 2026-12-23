import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { CommonActions, useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EMPTY_PROJECT, ProjectForm, type ProjectRow, type SaveProblem } from '../../components/project/ProjectForm';
import { SavedMoment, type SavedProject } from '../../components/project/SavedMoment';
import { removeNamedPhotoFiles } from '../../components/project/photoFiles';
import { Button, NavAction, NavBar, Tag } from '../../components/ui';
import { Colors } from '../../constants/colors';
import { GUTTER, Radius, Space, Typography } from '../../constants/typography';
import { useAuth } from '../../hooks/useAuth';
import { getMaterialBadgeColors } from '../../lib/materialColors';
import { MATERIAL_TYPES, materialLabel, typeGroup } from '../../lib/materialUtils';
import { supabase, uploadProjectPhoto } from '../../lib/supabase';

type RootStackParamList = {
  Tabs: { screen: 'Journal'; params?: { added: string } } | undefined;
  AddPhotos: undefined;
  AddDetails: { photos: string[] };
  AddMaterial: { projectId: string };
};
type Props = NativeStackScreenProps<RootStackParamList, 'AddDetails'>;

const NOT_SAVED = 'Everything you typed is still here. Check your connection and try again.';
const MAYBE_SAVED = {
  title: 'Your project may have been saved',
  text: 'The connection dropped before we could check. Everything you typed is still here: tap Save to try again. If you discard it, we’ll remove the project.',
};

export default function AddDetailsScreen({ route, navigation }: Props) {
  const { user } = useAuth();
  const [saved, setSaved] = useState<SavedProject | null>(null);
  // Chosen here and kept for every try, so an attempt that half worked can always be found, finished or undone.
  const [projectId] = useState(() => Crypto.randomUUID());
  const [photos] = useState(() => route.params.photos.map((uri) => ({ id: Crypto.randomUUID() as string, uri })));
  const done = useRef<SavedProject | null>(null);
  /** An earlier try may still be on the server. */
  const leftover = useRef(false);
  /** Photos to leave out of the next try, because they wouldn't upload and that was fine. */
  const leaveOut = useRef<string[]>([]);

  /** Takes a try back. The photo files go only once the project is surely gone, never from under it. */
  const undo = useCallback(async (userId: string) => {
    const { error } = await supabase.from('projects').delete().eq('id', projectId);
    leftover.current = !!error;
    if (!error) await removeNamedPhotoFiles(userId, photos.map((p) => p.id));
    return !error;
  }, [projectId, photos]);

  // Leaving after a try that couldn't be undone: try once more.
  const userId = user?.id;
  useEffect(() => () => {
    if (!leftover.current || !userId) return;
    undo(userId).then((gone) => {
      if (!gone) Alert.alert(MAYBE_SAVED.title, 'The connection dropped before we could check. Look in your journal, and delete it there if you don’t want it.');
    });
  }, [undo, userId]);

  /** What the server has, for when its reply was lost. */
  async function readBack() {
    const { data } = await supabase.from('projects').select('id, project_photos(id)').eq('id', projectId).maybeSingle();
    return data as { project_photos: { id: string }[] } | null;
  }

  async function save(row: ProjectRow): Promise<SaveProblem | null> {
    if (!user) return 'You’re signed out. Sign in and try again.';
    if (leftover.current && !(await undo(user.id))) return MAYBE_SAVED;

    const using = photos.filter((p) => !leaveOut.current.includes(p.id));
    leaveOut.current = [];
    const uploads = await Promise.allSettled(using.map((p) => uploadProjectPhoto(p.uri, user.id, p.id)));
    const urls = uploads.flatMap((u) => (u.status === 'fulfilled' ? [u.value] : []));
    if (urls.length < using.length) {
      await removeNamedPhotoFiles(user.id, photos.map((p) => p.id));
      const failed = photos.filter((p) => !using.includes(p) || uploads[using.indexOf(p)].status === 'rejected').map((p) => p.id);
      const all = failed.length === photos.length;
      return {
        title: photos.length === 1 ? 'Your photo didn’t upload' : all ? 'Your photos didn’t upload' : `${failed.length} of ${photos.length} photos didn’t upload`,
        text: 'Check your connection and try again. Photos must be under 10 MB. You can also save now and add photos later.',
        instead: { label: all ? 'Save without photos' : 'Save without them', prepare: () => { leaveOut.current = failed; } },
      };
    }

    // An error without a code means the server's answer never came, not that it said no.
    let { error } = await supabase.from('projects').insert({ id: projectId, user_id: user.id, ...row });
    if (error && !error.code && (await readBack())) error = null;
    if (!error && using.length) {
      ({ error } = await supabase.from('project_photos').insert(
        using.map((p, i) => ({ id: p.id, project_id: projectId, storage_url: urls[i], is_cover: i === 0, sort_order: i })),
      ));
      // The rows are added all together, so one that is already there means they all are.
      if (error?.code === '23505' || (error && !error.code && (await readBack())?.project_photos.length === using.length)) error = null;
    }
    if (error) return (await undo(user.id)) ? NOT_SAVED : MAYBE_SAVED;

    done.current = { title: row.title, madeFor: row.made_for, cover: using[0]?.uri ?? null };
    return null;
  }

  function handleSaved() {
    // Drop the photos step, so going back can't lead to saving the same project twice.
    navigation.dispatch((state) => {
      const routes = state.routes.filter((r) => r.name !== 'AddPhotos');
      return CommonActions.reset({ ...state, routes, index: routes.length - 1 });
    });
    setSaved(done.current);
  }

  if (saved) return <SavedStep project={saved} projectId={projectId} navigation={navigation} />;
  return (
    <ProjectForm
      screenTitle="About this project" intro={{ cover: photos[0]?.uri }} initial={EMPTY_PROJECT}
      onSave={save} onSaved={handleSaved} submitLabel="Save project"
    />
  );
}

type UsedMaterial = {
  id: string; brand: string | null; name: string | null; material_type: string | null; color_name: string | null; color_code: string | null;
  yarn_weight: string | null; fiber_content: string | null; needle_type: string | null; needle_material: string | null; needle_size_mm: number | null; needle_size_us: string | null;
};

function SavedStep({ project, projectId, navigation }: { project: SavedProject; projectId: string; navigation: Props['navigation'] }) {
  const insets = useSafeAreaInsets();
  const [materials, setMaterials] = useState<UsedMaterial[]>([]);
  const [failed, setFailed] = useState(false);
  const visits = useRef(0);

  // Runs again when coming back from adding a material.
  useFocusEffect(useCallback(() => {
    if (++visits.current === 1) return; // nothing added yet
    supabase.from('project_materials')
      .select('id, materials(id, brand, name, material_type, color_name, color_code, yarn_weight, fiber_content, needle_type, needle_material, needle_size_mm, needle_size_us)')
      .eq('project_id', projectId)
      .then(({ data }) => {
        setFailed(!data);
        if (data) setMaterials((data as unknown as { materials: UsedMaterial | null }[]).flatMap((link) => link.materials ?? []));
      });
  }, [projectId]));

  const addMaterial = () => navigation.navigate('AddMaterial', { projectId });
  const toJournal = () => navigation.popTo('Tabs', { screen: 'Journal', params: { added: projectId } });
  const note = failed ? 'The list of what you used didn’t load. Anything you added is saved with your project.' : null;
  if (!materials.length) return <SavedMoment project={project} note={note} onAddMaterials={addMaterial} onDone={toJournal} />;

  return (
    <View style={styles.container}>
      <NavBar title="What you used" right={<NavAction label="Done" strong onPress={toJournal} />} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Space.xxl }]}>
        <View style={styles.project}>
          {!!project.cover && <Image source={{ uri: project.cover }} style={styles.cover} accessible={false} />}
          <Text style={styles.title} numberOfLines={3}>{project.title}</Text>
        </View>
        {materials.map((m) => (
          <View key={m.id} style={styles.material}>
            <Text style={styles.materialName}>{materialLabel(m)}</Text>
            {!!m.material_type && (
              <Tag label={MATERIAL_TYPES.find((t) => t.value === typeGroup(m.material_type))!.label} colors={getMaterialBadgeColors(m.material_type)} style={styles.tag} />
            )}
          </View>
        ))}
        {!!note && <Text style={styles.note}>{note}</Text>}
        <Button label="Add another" icon="add" kind="quiet" onPress={addMaterial} style={styles.add} />
        <Button label="See it in my journal" onPress={toJournal} style={styles.done} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { flexGrow: 1, paddingHorizontal: GUTTER, paddingTop: Space.sm },
  project: { flexDirection: 'row', alignItems: 'center', gap: Space.lg, marginBottom: Space.md },
  cover: { width: 68, height: 68, borderRadius: Radius.md, backgroundColor: Colors.surfaceElevated, transform: [{ rotate: '-3deg' }] },
  title: { ...Typography.sectionTitle, flex: 1 },
  material: { flexDirection: 'row', alignItems: 'center', gap: Space.md, minHeight: 60, paddingVertical: Space.md, borderBottomWidth: 1, borderBottomColor: Colors.border },
  materialName: { ...Typography.cardTitle, flex: 1 },
  tag: { alignSelf: 'center', maxWidth: '45%' },
  note: { ...Typography.small, marginTop: Space.md },
  add: { marginTop: Space.xl },
  done: { marginTop: Space.md },
});
