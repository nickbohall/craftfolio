import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, NativeScrollEvent, NativeSyntheticEvent, Pressable, RefreshControl, ScrollView, StyleSheet, Text,
  TouchableOpacity, View, useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CommonActions, useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import { Fonts, GUTTER, Radius, Space, Typography } from '../../constants/typography';
import { Button, EmptyState, GiftTag, IconButton, STATUS, Tag } from '../../components/ui';
import { AddToStashSheet } from '../../components/materials/AddToStashSheet';
import { removePhotoFiles } from '../../components/project/photoFiles';
import { AmountSheet } from '../../components/journal/AmountSheet';
import { PhotoViewer } from '../../components/journal/PhotoViewer';
import { StitchCover } from '../../components/journal/StitchCover';
import { materialWords, stashUnit, usedText } from '../../components/journal/materialUse';
import type { Material, ProjectMaterial } from '../../components/journal/materialUse';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { supabase } from '../../lib/supabase';
import { fromDateString } from '../../lib/forms';
import { isNeedleType } from '../../lib/validation';
import type { MaterialType } from '../../lib/validation';
import { shareProject } from '../../lib/sharing';
import { deleteProject, formatAmount, removeMaterialUse, takenFromStash, tidied } from '../../lib/stash';

type RootStackParamList = {
  ProjectDetail: { projectId: string };
  EditProject: { projectId: string };
  EditPhotos: { projectId: string };
  AddMaterial: { projectId: string; materialId?: string };
  Person: { name: string };
};

type Photo = { id: string; storage_url: string; is_cover: boolean; sort_order: number };

type Project = {
  id: string;
  title: string;
  status: string;
  is_shareable: boolean;
  made_for: string | null;
  date_started: string | null;
  date_completed: string | null;
  hours_logged: number | null;
  technique_notes: string | null;
  pattern_source: string | null;
  pattern_name: string | null;
  pattern_designer: string | null;
  craft_types: { name: string } | null;
  project_photos: Photo[];
};

const PROJECT =
  'id, title, status, is_shareable, made_for, date_started, date_completed, hours_logged, technique_notes, pattern_source, pattern_name, pattern_designer, craft_types(name), project_photos(id, storage_url, is_cover, sort_order)';
const OFFLINE = 'Check your connection and try again.';
const EMPTY_HEADER = 200;
const BAR = 56;

const formatDate = (day: string) => fromDateString(day).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

export default function ProjectDetailScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'ProjectDetail'>>();
  const { projectId } = route.params;
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [project, setProject] = useState<Project | null>(null);
  const [projectState, setProjectState] = useState<'loading' | 'failed' | 'gone' | 'ready'>('loading');
  const [materials, setMaterials] = useState<ProjectMaterial[] | null>(null);
  const [materialsFailed, setMaterialsFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [photoIndex, setPhotoIndex] = useState(0);
  const [broken, setBroken] = useState<string[]>([]); // photos that didn't load
  const [viewing, setViewing] = useState<number | null>(null);
  const pager = useRef<ScrollView>(null);
  const [pastPhoto, setPastPhoto] = useState(false);

  const [editing, setEditing] = useState<ProjectMaterial | null>(null);
  const [stashing, setStashing] = useState<Material | null>(null);
  const [deleting, setDeleting] = useState(false);
  const allowNavigation = useUnsavedChanges(false, deleting);

  // Only the newest request may change the screen. Starting a write counts too: anything asked before it is out of date.
  const latest = useRef(0);
  const load = useCallback(async () => {
    const request = ++latest.current;
    const isLatest = () => request === latest.current;
    // Something added here and then discarded may still be on its way out.
    await tidied();
    await Promise.all([
      supabase.from('projects').select(PROJECT).eq('id', projectId).maybeSingle().then(({ data, error }) => {
        if (!isLatest()) return;
        // Keep what is already on screen when a refresh fails.
        if (error) return setProjectState((s) => (s === 'ready' ? s : 'failed'));
        if (!data) return setProjectState('gone');
        const loaded = data as unknown as Project;
        loaded.project_photos.sort((a, b) => Number(b.is_cover) - Number(a.is_cover) || a.sort_order - b.sort_order);
        setProject(loaded);
        setProjectState('ready');
      }),
      supabase.from('project_materials').select('id, quantity_used, stash_deducted, materials(*)').eq('project_id', projectId).then(({ data, error }) => {
        if (!isLatest()) return;
        setMaterialsFailed(!!error);
        // A link can outlive its material for a moment; there is nothing to show for it.
        if (data) setMaterials((data as unknown as ProjectMaterial[]).filter((pm) => pm.materials));
      }),
    ]);
    if (isLatest()) setRefreshing(false);
  }, [projectId]);
  const startWrite = () => { latest.current++; };

  useFocusEffect(useCallback(() => { load(); }, [load]));

  function updateMaterial(materialId: string, changes: Partial<Material>) {
    setMaterials((prev) => prev && prev.map((pm) => (pm.materials.id === materialId ? { ...pm, materials: { ...pm.materials, ...changes } } : pm)));
  }

  async function toggleFavorite(mat: Material) {
    startWrite();
    updateMaterial(mat.id, { is_favorited: !mat.is_favorited });
    const { error } = await supabase.from('materials').update({ is_favorited: !mat.is_favorited }).eq('id', mat.id);
    if (error) {
      updateMaterial(mat.id, { is_favorited: mat.is_favorited });
      Alert.alert('Couldn’t update favorites', OFFLINE);
    }
    load();
  }

  function handleRemoveMaterial(pm: ProjectMaterial) {
    const mat = pm.materials;
    const { full } = materialWords(mat);
    const remove = async (returnToStash: boolean) => {
      startWrite();
      try {
        await removeMaterialUse(pm.id, returnToStash);
        setMaterials((prev) => prev && prev.filter((other) => other.id !== pm.id));
      } catch {
        Alert.alert('Couldn’t remove it', OFFLINE);
      }
      load();
    };
    const taken = takenFromStash(pm, mat);
    if (taken > 0) {
      Alert.alert(`Remove ${full}?`, `This project ${pm.stash_deducted == null ? 'may have used' : 'used'} ${formatAmount(taken, stashUnit(mat))} from your stash.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove and put it back', onPress: () => remove(true) },
        { text: 'Remove only', style: 'destructive', onPress: () => remove(false) },
      ]);
      return;
    }
    const where = mat.quantity_in_stash != null ? 'It stays in your stash.'
      : mat.is_favorited ? 'It stays in your favorites on the Stash tab.' : 'It stays under “All” on the Stash tab.';
    Alert.alert(`Remove ${full}?`, where, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => remove(false) },
    ]);
  }

  function handleDeleteProject() {
    if (!project) return;
    const count = project.project_photos.length;
    const lost = `${count === 0 ? 'Its notes' : count === 1 ? 'Its photo and notes' : `Its ${count} photos and notes`} will be gone for good.`;
    const remove = async (returnToStash: boolean) => {
      setDeleting(true);
      try {
        await deleteProject(projectId, returnToStash);
      } catch {
        setDeleting(false);
        Alert.alert('Couldn’t delete the project', OFFLINE);
        return;
      }
      removePhotoFiles(project.project_photos.map((photo) => photo.storage_url));
      if (!navigation.isFocused()) return setDeleting(false);
      allowNavigation();
      // It may also be further back, if they came here from a person's page.
      navigation.dispatch((state) => {
        const routes = state.routes.filter((r) => (r.params as { projectId?: string } | undefined)?.projectId !== projectId);
        return CommonActions.reset({ ...state, routes, index: routes.length - 1 } as any);
      });
    };
    // If the materials couldn't be loaded, offer to put them back anyway: the database knows what was taken.
    const tookStash = !materials || materials.some((pm) => takenFromStash(pm, pm.materials) > 0);
    Alert.alert(`Delete ${project.title}?`, lost, [
      { text: 'Cancel', style: 'cancel' },
      ...(tookStash ? [{ text: 'Delete and put materials back', style: 'destructive' as const, onPress: () => remove(true) }] : []),
      { text: tookStash ? 'Delete only' : 'Delete', style: 'destructive', onPress: () => remove(false) },
    ]);
  }

  async function handleShareProject() {
    if (!project) return;
    const isPublic = await shareProject(projectId, project.is_shareable);
    if (isPublic === project.is_shareable) return;
    setProject((prev) => prev && { ...prev, is_shareable: isPublic });
    load();
  }

  if (projectState === 'gone' || !project) {
    return (
      <View style={styles.container}>
        <View style={[styles.bar, { paddingTop: Math.max(insets.top, 12) }]}>
          <IconButton icon="chevron-back" label="Back" onPress={() => navigation.goBack()} style={styles.barButton} />
        </View>
        {projectState === 'gone' ? (
          <EmptyState title="This project isn’t here any more" text="It was deleted, maybe on another device." action="Go back" onAction={() => navigation.goBack()} />
        ) : projectState === 'failed' ? (
          <EmptyState title="Couldn’t load this project" text="Check your connection. Your project is safe." action="Try again" onAction={() => { setProjectState('loading'); load(); }} />
        ) : (
          <View style={styles.centered}><ActivityIndicator size="large" color={Colors.primary} accessibilityLabel="Loading" /></View>
        )}
      </View>
    );
  }

  const photos = project.project_photos;
  const status = STATUS[project.status];
  const madeFor = project.made_for?.trim();
  const craft = project.craft_types?.name;
  const headerHeight = photos.length ? Math.round(Math.min(width * 1.1, height * 0.55)) : EMPTY_HEADER;
  const barHeight = Math.max(insets.top, 12) + BAR;
  const shownPhoto = Math.min(photoIndex, photos.length - 1);
  const facts = [
    ['Craft', craft],
    ['Started', project.date_started && formatDate(project.date_started)],
    ['Finished', project.date_completed && formatDate(project.date_completed)],
    ['Time', project.hours_logged != null && `${project.hours_logged} ${Number(project.hours_logged) === 1 ? 'hour' : 'hours'}`],
  ].filter((f): f is [string, string] => !!f[1]);
  const patternBy = [project.pattern_name, project.pattern_designer && `by ${project.pattern_designer}`].filter(Boolean).join(' ');
  const barButton = [styles.barButton, !pastPhoto && styles.floatingButton];

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + Space.xxl }} scrollEventThrottle={16}
        onScroll={(e) => setPastPhoto(e.nativeEvent.contentOffset.y > headerHeight - barHeight)}
        refreshControl={
          <RefreshControl
            refreshing={refreshing} progressViewOffset={insets.top} tintColor={Colors.primary} colors={[Colors.primary]}
            onRefresh={() => { setRefreshing(true); setBroken([]); load(); }}
          />
        }
      >
        <View style={[styles.photos, { height: headerHeight }]}>
          {photos.length > 0 ? (
            <ScrollView
              ref={pager} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={16}
              onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => setPhotoIndex(Math.max(0, Math.round(e.nativeEvent.contentOffset.x / width)))}
            >
              {photos.map((photo, i) => (
                <Pressable
                  key={photo.id} onPress={() => setViewing(i)} accessibilityRole="imagebutton"
                  accessibilityLabel={`${project.title}, photo ${i + 1} of ${photos.length}`} accessibilityHint="Shows the whole photo"
                >
                  {broken.includes(photo.storage_url) ? <StitchCover craft={craft} width={width} height={headerHeight} /> : (
                    <Image
                      source={{ uri: photo.storage_url }} style={{ width, height: headerHeight }} resizeMode="cover"
                      onError={() => setBroken((b) => [...b, photo.storage_url])}
                    />
                  )}
                </Pressable>
              ))}
            </ScrollView>
          ) : <StitchCover craft={craft} width={width} height={headerHeight} />}
          {photos.length > 1 && (
            <View style={styles.position} pointerEvents="none">
              {photos.length <= 8
                ? photos.map((photo, i) => <View key={photo.id} style={[styles.dot, i === shownPhoto && styles.dotActive]} />)
                : <Text style={styles.photoCount}>{shownPhoto + 1} of {photos.length}</Text>}
            </View>
          )}
          <TouchableOpacity style={styles.editPhotos} onPress={() => navigation.navigate('EditPhotos', { projectId })} accessibilityRole="button" accessibilityLabel={photos.length ? 'Edit photos' : 'Add a photo'}>
            <Ionicons name={photos.length ? 'images-outline' : 'camera-outline'} size={17} color={Colors.primary} />
            <Text style={styles.editPhotosText}>{photos.length ? 'Edit photos' : 'Add a photo'}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.body}>
          <Text style={styles.title} accessibilityRole="header">{project.title}</Text>
          <View style={styles.tags}>
            {status && <Tag label={status.label} tone={status.tone} />}
            {project.is_shareable && <Tag label="Public" tone="brand" />}
          </View>
          {!!madeFor && (
            <TouchableOpacity
              style={styles.gift} activeOpacity={0.8} onPress={() => navigation.navigate('Person', { name: madeFor })}
              accessibilityRole="button" accessibilityLabel={`Made for ${madeFor}`} accessibilityHint="Shows everything you made for them"
            >
              <GiftTag name={madeFor} />
              <Ionicons name="chevron-forward" size={20} color={Colors.primary} />
            </TouchableOpacity>
          )}

          {facts.length > 0 && (
            <View style={styles.facts}>
              {facts.map(([label, value]) => (
                <View key={label} style={styles.fact}>
                  <Text style={styles.factLabel}>{label}</Text>
                  <Text style={styles.factValue}>{value}</Text>
                </View>
              ))}
            </View>
          )}

          {!!project.technique_notes && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle} accessibilityRole="header">Notes</Text>
              <Text style={styles.bodyText}>{project.technique_notes}</Text>
            </View>
          )}
          {(!!patternBy || !!project.pattern_source) && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle} accessibilityRole="header">Pattern</Text>
              {!!patternBy && <Text style={styles.bodyText}>{patternBy}</Text>}
              {!!project.pattern_source && <Text style={styles.quiet}>{project.pattern_source}</Text>}
            </View>
          )}

          <View style={styles.section}>
            <Text style={styles.sectionTitle} accessibilityRole="header">What you used</Text>
            {materials ? (
              <>
                {materials.length === 0 && <Text style={styles.quiet}>Log the yarn, fabric or tools you used, so you can find them again.</Text>}
                {materials.map((pm) => (
                  <MaterialUse
                    key={pm.id} pm={pm}
                    onOpen={() => navigation.navigate('AddMaterial', { projectId, materialId: pm.materials.id })}
                    onAmount={() => setEditing(pm)} onStash={() => setStashing(pm.materials)}
                    onFavorite={() => toggleFavorite(pm.materials)} onRemove={() => handleRemoveMaterial(pm)}
                  />
                ))}
                <Button label="Add what you used" icon="add" kind="quiet" onPress={() => navigation.navigate('AddMaterial', { projectId })} style={styles.addMaterial} />
              </>
            ) : materialsFailed ? (
              <>
                <Text style={styles.quiet}>Couldn’t load your materials</Text>
                <Button label="Try again" kind="quiet" onPress={() => { setMaterialsFailed(false); load(); }} style={styles.retry} />
              </>
            ) : <ActivityIndicator color={Colors.primary} style={styles.materialsLoading} accessibilityLabel="Loading materials" />}
          </View>

          <Button label="Delete project" kind="danger" onPress={handleDeleteProject} style={styles.delete} />
        </View>
      </ScrollView>

      <View style={[styles.bar, styles.barOver, pastPhoto && styles.barSolid, { paddingTop: Math.max(insets.top, 12) }]} pointerEvents="box-none">
        <IconButton icon="chevron-back" label="Back" onPress={() => navigation.goBack()} style={barButton} />
        {pastPhoto ? <Text style={styles.barTitle} numberOfLines={1}>{project.title}</Text> : <View style={styles.barSpace} pointerEvents="none" />}
        <IconButton icon="share-outline" label="Share" onPress={handleShareProject} style={barButton} />
        <IconButton icon="pencil" size={19} label="Edit project" onPress={() => navigation.navigate('EditProject', { projectId })} style={barButton} />
      </View>

      <PhotoViewer
        photos={photos} title={project.title} start={viewing}
        onClose={(index) => {
          setViewing(null);
          pager.current?.scrollTo({ x: index * width, animated: false });
        }}
      />
      <AmountSheet
        pm={editing} onClose={() => setEditing(null)} onSaving={startWrite} onFailed={load}
        onSaved={(linkId, quantity, result) => {
          setMaterials((prev) => {
            const materialId = prev?.find((pm) => pm.id === linkId)?.materials.id;
            return prev && prev.map((pm) => ({
              ...pm,
              quantity_used: pm.id === linkId ? quantity : pm.quantity_used,
              materials: pm.materials.id === materialId ? { ...pm.materials, quantity_in_stash: result.quantity_in_stash } : pm.materials,
            }));
          });
          load();
        }}
      />
      <AddToStashSheet
        material={stashing} onClose={() => setStashing(null)}
        onSaved={(id, changes) => {
          startWrite();
          updateMaterial(id, changes);
          setStashing((open) => (open?.id === id ? null : open));
          load();
        }}
      />

      {deleting && (
        <View style={styles.busy} accessibilityViewIsModal accessibilityLiveRegion="assertive">
          <ActivityIndicator size="large" color={Colors.primary} />
          <Text style={styles.busyText}>Deleting…</Text>
        </View>
      )}
    </View>
  );
}

/** One material: what it is, how much went into this project, and what can be done with it. */
function MaterialUse({ pm, onOpen, onAmount, onStash, onFavorite, onRemove }: {
  pm: ProjectMaterial; onOpen: () => void; onAmount: () => void; onStash: () => void; onFavorite: () => void; onRemove: () => void;
}) {
  const mat = pm.materials;
  const { name, detail, full } = materialWords(mat);
  const used = usedText(pm);
  const needsAmount = !isNeedleType(mat.material_type as MaterialType) || !!used;
  return (
    <View style={[styles.material, !needsAmount && styles.materialInline]}>
      <TouchableOpacity
        style={[styles.materialMain, !needsAmount && styles.materialMainInline]} activeOpacity={0.7} hitSlop={{ bottom: 6 }} accessibilityRole="button" accessibilityLabel={`Edit ${full}`} onPress={onOpen}
        onLongPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onRemove(); }}
      >
        <Text style={styles.materialName}>{name}</Text>
        {!!detail && <Text style={styles.quiet}>{detail}</Text>}
      </TouchableOpacity>
      <View style={styles.materialActions}>
        {needsAmount ? (
          <TouchableOpacity style={styles.used} onPress={onAmount} accessibilityRole="button" accessibilityLabel={used ? `Used ${used}. Change` : 'Add amount used'}>
            <Text style={styles.usedText}>{used ? `Used ${used}` : 'Add amount used'}</Text>
          </TouchableOpacity>
        ) : null}
        <View style={styles.materialIcons}>
          {mat.quantity_in_stash == null && <IconButton icon="basket-outline" size={20} label={`Add ${full} to stash`} onPress={onStash} style={styles.materialIcon} />}
          <IconButton
            icon={mat.is_favorited ? 'heart' : 'heart-outline'} size={20} color={mat.is_favorited ? Colors.warning : Colors.textTertiary} style={styles.materialIcon}
            label={mat.is_favorited ? `Remove ${full} from favorites` : `Add ${full} to favorites`} onPress={onFavorite}
          />
          <IconButton icon="close" size={20} color={Colors.textTertiary} label={`Remove ${full} from project`} onPress={onRemove} style={styles.materialIcon} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 80 },

  photos: { backgroundColor: Colors.primaryUltraLight, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, overflow: 'hidden' },
  position: {
    position: 'absolute', left: GUTTER - 4, bottom: 22, minHeight: 28, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11,
    borderRadius: 14, backgroundColor: '#33251FB3',
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#FFFFFF8C' },
  dotActive: { width: 20, backgroundColor: Colors.white },
  photoCount: { fontFamily: Fonts.bodyBold, fontSize: 14, lineHeight: 19, color: Colors.white },
  editPhotos: {
    position: 'absolute', right: GUTTER - 4, bottom: 14, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 16,
    borderRadius: Radius.pill, backgroundColor: '#FFFFFFF2',
  },
  editPhotosText: { fontFamily: Fonts.bodyBold, fontSize: 14, color: Colors.primary },

  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: GUTTER - 4, paddingBottom: 6 },
  barOver: { position: 'absolute', top: 0, left: 0, right: 0, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: 'transparent' },
  barSolid: { backgroundColor: Colors.background, borderBottomColor: Colors.border },
  barButton: { width: 44, height: 44, borderRadius: 22, marginTop: 5 },
  floatingButton: { backgroundColor: '#FFFFFFF2' },
  barTitle: { ...Typography.navTitle, flex: 1, marginTop: 5 },
  barSpace: { flex: 1 },

  body: { paddingHorizontal: GUTTER, paddingTop: Space.xl },
  title: Typography.pageTitle,
  tags: { flexDirection: 'row', gap: Space.sm, marginTop: 10 },
  gift: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '94%', gap: Space.sm, marginTop: Space.xl, marginLeft: 2 },
  facts: { marginTop: Space.xl, gap: 10 },
  fact: { flexDirection: 'row', alignItems: 'baseline' },
  factLabel: { ...Typography.label, fontSize: 15, width: 92 },
  factValue: { ...Typography.body, flex: 1 },
  section: { marginTop: Space.xxl },
  sectionTitle: { ...Typography.sectionTitle, marginBottom: 6 },
  bodyText: Typography.body,
  quiet: { ...Typography.body, fontSize: 15, lineHeight: 21, color: Colors.textSecondary },

  material: { paddingBottom: 2, borderBottomWidth: 1, borderBottomColor: Colors.border },
  materialInline: { flexDirection: 'row', alignItems: 'center' },
  materialMain: { paddingTop: 14 },
  materialMainInline: { flex: 1, paddingBottom: Space.md },
  materialName: { ...Typography.cardTitle, fontSize: 17, lineHeight: 22 },
  materialActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  materialIcons: { flexDirection: 'row', marginRight: -12 },
  materialIcon: { width: 44, height: 44 },
  used: { minHeight: 44, minWidth: 44, justifyContent: 'center', flexShrink: 1 },
  usedText: { fontFamily: Fonts.bodyBold, fontSize: 15, lineHeight: 20, color: Colors.primary },
  addMaterial: { marginTop: Space.lg },
  retry: { alignSelf: 'flex-start', marginTop: Space.md },
  materialsLoading: { alignSelf: 'flex-start', marginTop: Space.md },
  delete: { marginTop: Space.xl },

  busy: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: Space.md, backgroundColor: '#FAF8F5E6' },
  busyText: { ...Typography.cardTitle, color: Colors.textSecondary },
});
