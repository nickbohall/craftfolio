import React, { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { CommonActions, useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EMPTY_PROJECT, ProjectForm, type ProjectRow } from '../../components/project/ProjectForm';
import { removePhotoFiles } from '../../components/project/photoFiles';
import { Button, EmptyState, NavAction, NavBar, Tag } from '../../components/ui';
import { Colors } from '../../constants/colors';
import { GUTTER, Space, Typography } from '../../constants/typography';
import { useAuth } from '../../hooks/useAuth';
import { getMaterialBadgeColors } from '../../lib/materialColors';
import { getMaterialDisplayName } from '../../lib/materialUtils';
import { supabase, uploadProjectPhoto } from '../../lib/supabase';

const mascotHappy = require('../../../assets/images/mascot-happy.png');

type RootStackParamList = {
  Tabs: undefined;
  AddPhotos: undefined;
  AddDetails: { photos: string[] };
  AddMaterial: { projectId: string };
};
type SavedMaterial = { id: string; brand: string | null; name: string | null; material_type: string | null };
type Props = NativeStackScreenProps<RootStackParamList, 'AddDetails'>;

export default function AddDetailsScreen({ route, navigation }: Props) {
  const { photos } = route.params;
  const { user } = useAuth();
  const [saved, setSaved] = useState(false);
  // Chosen here so an attempt that half worked can always be found and undone.
  const [projectId] = useState(() => Crypto.randomUUID());
  const leftover = useRef(false);

  async function deleteAttempt() {
    const { error } = await supabase.from('projects').delete().eq('id', projectId);
    leftover.current = !!error;
    return !error;
  }

  async function save(row: ProjectRow): Promise<string | null> {
    const offline = 'Everything you typed is still here. Check your connection and try again.';
    if (!user) return 'You’re signed out. Sign in and try again.';
    if (leftover.current && !(await deleteAttempt())) return offline;

    const uploads = await Promise.allSettled(photos.map((uri) => uploadProjectPhoto(uri, user.id)));
    const urls = uploads.flatMap((u) => (u.status === 'fulfilled' ? [u.value] : []));
    if (urls.length < photos.length) {
      await removePhotoFiles(urls);
      return 'Some photos didn’t upload. Photos must be under 10 MB. Check your connection and try again.';
    }

    let { error } = await supabase.from('projects').insert({ id: projectId, user_id: user.id, ...row });
    if (!error && urls.length) {
      ({ error } = await supabase.from('project_photos').insert(
        urls.map((url, i) => ({ project_id: projectId, storage_url: url, is_cover: i === 0, sort_order: i })),
      ));
    }
    if (error) {
      await deleteAttempt();
      await removePhotoFiles(urls);
      return offline;
    }
    return null;
  }

  function handleSaved() {
    // Drop the photos step, so going back can't lead to saving the same project twice.
    navigation.dispatch((state) => {
      const routes = state.routes.filter((r) => r.name !== 'AddPhotos');
      return CommonActions.reset({ ...state, routes, index: routes.length - 1 });
    });
    setSaved(true);
  }

  if (saved) return <AddMaterialsStep projectId={projectId} navigation={navigation} />;
  return <ProjectForm screenTitle="Project details" initial={EMPTY_PROJECT} onSave={save} onSaved={handleSaved} submitLabel="Save project" />;
}

function AddMaterialsStep({ projectId, navigation }: { projectId: string; navigation: Props['navigation'] }) {
  const insets = useSafeAreaInsets();
  const [materials, setMaterials] = useState<SavedMaterial[]>([]);

  // Runs again when coming back from adding a material.
  useFocusEffect(useCallback(() => {
    (async () => {
      const { data: links } = await supabase.from('project_materials').select('material_id').eq('project_id', projectId);
      if (!links?.length) {
        if (links) setMaterials([]);
        return;
      }
      const { data } = await supabase.from('materials').select('id, brand, name, material_type').in('id', links.map((l) => l.material_id));
      if (data) setMaterials(data);
    })();
  }, [projectId]));

  const addMaterial = () => navigation.navigate('AddMaterial', { projectId });
  return (
    <View style={styles.container}>
      <NavBar title="Materials" right={<NavAction label="Done" strong onPress={() => navigation.popToTop()} />} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Space.xxl }]}>
        {materials.length === 0 ? (
          <EmptyState
            image={mascotHappy} title="Project saved" text="Want to log the yarn, fabric or tools you used? You can also do it later."
            action="Add material" onAction={addMaterial}
          />
        ) : (
          <>
            <Text style={styles.intro}>What you used for this project.</Text>
            {materials.map((m) => (
              <View key={m.id} style={styles.material}>
                <Text style={styles.materialName}>{getMaterialDisplayName(m)}</Text>
                {!!m.material_type && <Tag label={m.material_type} colors={getMaterialBadgeColors(m.material_type)} />}
              </View>
            ))}
            <Button label="Add another" icon="add" kind="quiet" onPress={addMaterial} style={styles.add} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { flexGrow: 1, paddingHorizontal: GUTTER },
  intro: { ...Typography.body, color: Colors.textSecondary, marginBottom: Space.sm },
  material: { flexDirection: 'row', alignItems: 'center', gap: Space.md, minHeight: 56, borderBottomWidth: 1, borderBottomColor: Colors.border },
  materialName: { ...Typography.cardTitle, flex: 1, paddingVertical: Space.md },
  add: { marginTop: Space.xl },
});
