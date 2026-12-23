import React, { useState, useCallback } from 'react';
import {
  ActivityIndicator, Alert, Image, NativeScrollEvent, NativeSyntheticEvent, RefreshControl, ScrollView, StyleSheet, Text,
  TouchableOpacity, View, useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Colors } from '../../constants/colors';
import { Fonts, GUTTER, Radius, Space, Typography } from '../../constants/typography';
import { Button, Chip, EmptyState, Field, GiftTag, IconButton, STATUS, Sheet, Tag } from '../../components/ui';
import { supabase } from '../../lib/supabase';
import { getMaterialDisplayName } from '../../lib/materialUtils';
import { getDefaultStashUnit, isNeedleType } from '../../lib/validation';
import type { MaterialType } from '../../lib/validation';
import { shareProject } from '../../lib/sharing';
import { extractStoragePath } from '../../lib/storagePaths';

const mascotIcon = require('../../../assets/images/mascot-icon.png');

type RootStackParamList = {
  ProjectDetail: { projectId: string };
  EditProject: { projectId: string };
  EditPhotos: { projectId: string };
  AddMaterial: { projectId: string; materialId?: string };
  Upgrade: undefined;
};

type Photo = {
  id: string;
  storage_url: string;
  is_cover: boolean;
  sort_order: number;
};

type Material = {
  id: string;
  material_type: string | null;
  brand: string | null;
  name: string | null;
  color_name: string | null;
  yarn_weight: string | null;
  needle_size_mm: number | null;
  needle_size_us: string | null;
  needle_type: string | null;
  is_favorited: boolean;
  quantity_in_stash: number | null;
  stash_unit: string | null;
  yardage_per_skein: number | null;
  weight_per_skein_grams: number | null;
};

type ProjectMaterial = {
  id: string;
  quantity_used: string | null;
  materials: Material;
};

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

export default function ProjectDetailScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'ProjectDetail'>>();
  const { projectId } = route.params;
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [project, setProject] = useState<Project | null>(null);
  const [materials, setMaterials] = useState<ProjectMaterial[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);

  const fetchData = useCallback(async () => {
    const projectRes = await (supabase
      .from('projects') as any)
      .select(
        'id, title, status, is_shareable, made_for, date_started, date_completed, hours_logged, technique_notes, pattern_source, pattern_name, pattern_designer, craft_types(name), project_photos(id, storage_url, is_cover, sort_order)'
      )
      .eq('id', projectId)
      .single();

    const materialsRes = await (supabase
      .from('project_materials') as any)
      .select('id, quantity_used, materials(*)')
      .eq('project_id', projectId);

    if (projectRes.data) {
      const p = projectRes.data as unknown as Project;
      p.project_photos.sort((a, b) => {
        if (a.is_cover && !b.is_cover) return -1;
        if (!a.is_cover && b.is_cover) return 1;
        return a.sort_order - b.sort_order;
      });
      setProject(p);
    }

    if (materialsRes.data) {
      setMaterials(materialsRes.data as unknown as ProjectMaterial[]);
    }

    setLoading(false);
    setRefreshing(false);
  }, [projectId]);

  useFocusEffect(
    useCallback(() => {
      fetchData();
    }, [fetchData])
  );

  function formatDate(dateStr: string): string {
    const date = new Date(dateStr + 'T00:00:00');
    return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  }

  function handleScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const index = Math.round(e.nativeEvent.contentOffset.x / width);
    setActivePhotoIndex(index);
  }

  function getMaterialSpec(mat: Material): string | null {
    if (mat.material_type === 'yarn' && mat.yarn_weight) return mat.yarn_weight;
    if ((mat.material_type === 'needle' || mat.material_type === 'hook') && mat.needle_size_mm) {
      const us = mat.needle_size_us ? ` (${mat.needle_size_us})` : '';
      const type = mat.needle_type ? ` ${mat.needle_type}` : '';
      return `${mat.needle_size_mm}mm${us}${type}`;
    }
    return null;
  }

  function handleRemoveMaterial(projectMaterialId: string) {
    Alert.alert(
      'Remove Material',
      'Remove this material from the project?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            await supabase
              .from('project_materials')
              .delete()
              .eq('id', projectMaterialId);
            setMaterials((prev) => prev.filter((pm) => pm.id !== projectMaterialId));
          },
        },
      ]
    );
  }

  function handleDeleteProject() {
    Alert.alert(
      'Delete Project',
      'Are you sure? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const paths = (project?.project_photos ?? [])
              .map((photo) => extractStoragePath(photo.storage_url))
              .filter((path): path is string => path !== null);
            // Photo and material rows are removed with the project (on delete cascade).
            const { error } = await supabase.from('projects').delete().eq('id', projectId);
            if (error) {
              Alert.alert('Could not delete project', 'Please check your connection and try again.');
              return;
            }
            if (paths.length > 0) {
              await supabase.storage.from('project-photos').remove(paths);
            }
            navigation.goBack();
          },
        },
      ]
    );
  }

  async function handleShareProject() {
    if (!project) return;
    const isPublic = await shareProject(projectId, project.is_shareable);
    setProject((prev) => prev && { ...prev, is_shareable: isPublic });
  }

  function getMaterialTitle(mat: Material): string {
    return getMaterialDisplayName(mat);
  }

  // Edit quantity used
  const [editingPm, setEditingPm] = useState<ProjectMaterial | null>(null);
  const [editQtyValue, setEditQtyValue] = useState('');
  const [editUsageUnit, setEditUsageUnit] = useState<'skeins' | 'grams' | 'yards'>('skeins');

  // Add to stash
  const [stashMaterial, setStashMaterial] = useState<Material | null>(null);
  const [stashQtyValue, setStashQtyValue] = useState('');
  const [stashUnit, setStashUnit] = useState<string | null>(null);
  const [savingStash, setSavingStash] = useState(false);

  function openAddToStash(mat: Material) {
    const defaultUnit = getDefaultStashUnit(mat.material_type as MaterialType);
    setStashMaterial(mat);
    setStashQtyValue('');
    setStashUnit(defaultUnit);
  }

  async function saveAddToStash() {
    if (!stashMaterial) return;
    setSavingStash(true);
    const needle = isNeedleType(stashMaterial.material_type as MaterialType);
    const qty = needle ? 1 : (stashQtyValue.trim() ? Number(stashQtyValue.trim()) : null);

    if (!needle && (qty === null || isNaN(qty) || qty <= 0)) {
      Alert.alert('Quantity required', 'Please enter a quantity to add to your stash.');
      setSavingStash(false);
      return;
    }

    const updates: Record<string, any> = {
      quantity_in_stash: needle ? 1 : qty,
      stash_status: 'in_stash',
    };
    if (!needle && stashUnit) {
      updates.stash_unit = stashUnit;
    }

    await supabase.from('materials').update(updates).eq('id', stashMaterial.id);

    // Update local state so the icon fills immediately
    setMaterials((prev) =>
      prev.map((pm) =>
        pm.materials.id === stashMaterial.id
          ? { ...pm, materials: { ...pm.materials, quantity_in_stash: updates.quantity_in_stash, stash_unit: updates.stash_unit ?? pm.materials.stash_unit } }
          : pm
      )
    );

    setSavingStash(false);
    setStashMaterial(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }

  async function toggleFavorite(mat: Material) {
    const newValue = !mat.is_favorited;
    await supabase.from('materials').update({ is_favorited: newValue }).eq('id', mat.id);
    setMaterials((prev) =>
      prev.map((pm) =>
        pm.materials.id === mat.id
          ? { ...pm, materials: { ...pm.materials, is_favorited: newValue } }
          : pm
      )
    );
  }

  function parseStoredQuantity(stored: string | null): { value: string; unit: 'skeins' | 'grams' | 'yards' } {
    if (!stored) return { value: '', unit: 'skeins' };
    const gramsMatch = stored.match(/^([\d.]+)\s*grams?$/i);
    if (gramsMatch) return { value: gramsMatch[1], unit: 'grams' };
    const yardsMatch = stored.match(/^([\d.]+)\s*yards?$/i);
    if (yardsMatch) return { value: yardsMatch[1], unit: 'yards' };
    return { value: stored, unit: 'skeins' };
  }

  function openEditQuantity(pm: ProjectMaterial) {
    const parsed = parseStoredQuantity(pm.quantity_used);
    setEditingPm(pm);
    setEditQtyValue(parsed.value);
    setEditUsageUnit(pm.materials.material_type === 'yarn' ? parsed.unit : 'skeins');
  }

  function convertToSkeins(value: number, unit: 'skeins' | 'grams' | 'yards', mat: Material): number | null {
    if (unit === 'skeins') return value;
    if (unit === 'grams') {
      const wps = mat.weight_per_skein_grams;
      if (!wps || wps <= 0) return null;
      return value / wps;
    }
    if (unit === 'yards') {
      const yps = mat.yardage_per_skein;
      if (!yps || yps <= 0) return null;
      return value / yps;
    }
    return value;
  }

  async function saveEditQuantity() {
    if (!editingPm) return;
    const mat = editingPm.materials;
    const rawValue = editQtyValue.trim();
    const isYarnAltUnit = mat.material_type === 'yarn' && editUsageUnit !== 'skeins';

    // Format stored string
    const newQtyStr = rawValue
      ? (isYarnAltUnit ? `${rawValue} ${editUsageUnit}` : rawValue)
      : null;
    const oldParsed = parseStoredQuantity(editingPm.quantity_used);

    // Update project_materials row
    await supabase
      .from('project_materials')
      .update({ quantity_used: newQtyStr })
      .eq('id', editingPm.id);

    // Stash delta: adjust if this is a stash material (not needle/hook)
    const isStash = mat.quantity_in_stash != null;
    const isNeedle = mat.material_type === 'needle' || mat.material_type === 'hook';
    if (isStash && !isNeedle) {
      const oldValue = oldParsed.value ? Number(oldParsed.value) : 0;
      const newValue = rawValue ? Number(rawValue) : 0;

      const oldSkeins = !isNaN(oldValue) && oldValue > 0
        ? convertToSkeins(oldValue, oldParsed.unit, mat) ?? 0
        : 0;
      const newSkeins = !isNaN(newValue) && newValue > 0
        ? convertToSkeins(newValue, editUsageUnit, mat)
        : 0;

      if (newSkeins === null) {
        // Can't convert — warn
        Alert.alert(
          'Stash not updated',
          `${editUsageUnit === 'grams' ? 'Weight' : 'Yardage'} per skein is not set, so your stash could not be adjusted.`
        );
      } else {
        const delta = (newSkeins ?? 0) - oldSkeins;
        if (!isNaN(delta) && delta !== 0) {
          const currentStash = mat.quantity_in_stash ?? 0;
          const updatedStash = Math.max(0, currentStash - delta);
          const updates: any = { quantity_in_stash: updatedStash };
          if (updatedStash === 0) updates.stash_status = 'used_up';
          await supabase.from('materials').update(updates).eq('id', mat.id);
        }
      }
    }

    // Update local state
    setMaterials((prev) =>
      prev.map((pm) => pm.id === editingPm.id ? { ...pm, quantity_used: newQtyStr } : pm)
    );
    setEditingPm(null);
  }

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  if (!project) {
    return (
      <View style={styles.centered}>
        <EmptyState title="Can’t open this project" text="It may have been deleted, or you might be offline." action="Try again" onAction={() => { setLoading(true); fetchData(); }} />
        <Button label="Go back" kind="link" onPress={() => navigation.goBack()} style={{ marginBottom: 80 }} />
      </View>
    );
  }

  const photos = project.project_photos;
  const status = STATUS[project.status];
  const madeFor = project.made_for?.trim();
  const photoHeight = Math.min(width * 1.1, height * 0.55);
  const facts = [
    ['Craft', project.craft_types?.name],
    ['Started', project.date_started && formatDate(project.date_started)],
    ['Finished', project.date_completed && formatDate(project.date_completed)],
    ['Time', project.hours_logged != null && `${project.hours_logged} ${Number(project.hours_logged) === 1 ? 'hour' : 'hours'}`],
  ].filter((f): f is [string, string] => !!f[1]);
  const patternBy = [project.pattern_name, project.pattern_designer && `by ${project.pattern_designer}`].filter(Boolean).join(' ');

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + Space.xxl }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing} progressViewOffset={insets.top} tintColor={Colors.primary} colors={[Colors.primary]}
            onRefresh={() => { setRefreshing(true); fetchData(); }}
          />
        }
      >
        <View style={[styles.photos, { height: photoHeight }]}>
          {photos.length > 0 ? (
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScroll={handleScroll} scrollEventThrottle={16}>
              {photos.map((photo, i) => (
                <Image
                  key={photo.id} source={{ uri: photo.storage_url }} style={{ width, height: photoHeight }} resizeMode="cover"
                  accessibilityLabel={`${project.title}, photo ${i + 1} of ${photos.length}`}
                />
              ))}
            </ScrollView>
          ) : (
            <View style={styles.noPhoto}>
              <Image source={mascotIcon} style={styles.noPhotoMascot} resizeMode="contain" />
            </View>
          )}
          {photos.length > 1 && (
            <View style={styles.dots} pointerEvents="none">
              {photos.length <= 8
                ? photos.map((photo, i) => <View key={photo.id} style={[styles.dot, i === activePhotoIndex && styles.dotActive]} />)
                : <Text style={styles.photoCount}>{activePhotoIndex + 1} of {photos.length}</Text>}
            </View>
          )}
          <TouchableOpacity style={styles.editPhotos} onPress={() => navigation.navigate('EditPhotos', { projectId })} accessibilityRole="button">
            <Ionicons name="images-outline" size={16} color={Colors.primary} />
            <Text style={styles.editPhotosText}>{photos.length ? 'Edit photos' : 'Add photos'}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.body}>
          <Text style={styles.title} accessibilityRole="header">{project.title}</Text>
          <View style={styles.tags}>
            {status && <Tag label={status.label} tone={status.tone} />}
            {project.is_shareable && <Tag label="Public" tone="brand" />}
          </View>
          {!!madeFor && <GiftTag name={madeFor} style={styles.gift} />}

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
              <Text style={styles.sectionTitle}>Notes</Text>
              <Text style={styles.bodyText}>{project.technique_notes}</Text>
            </View>
          )}
          {(!!patternBy || !!project.pattern_source) && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Pattern</Text>
              {!!patternBy && <Text style={styles.bodyText}>{patternBy}</Text>}
              {!!project.pattern_source && <Text style={styles.quiet}>{project.pattern_source}</Text>}
            </View>
          )}

          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Materials</Text>
            {materials.length === 0 && <Text style={styles.quiet}>Log the yarn, fabric or tools you used, so you can find them again.</Text>}
            {materials.map((pm) => {
              const mat = pm.materials;
              const spec = getMaterialSpec(mat);
              const name = getMaterialTitle(mat);
              const inStash = mat.quantity_in_stash != null;
              const used = pm.quantity_used && `${pm.quantity_used}${/[a-z]/i.test(pm.quantity_used) || !mat.stash_unit ? '' : ` ${mat.stash_unit}`}`;
              return (
                <View key={pm.id} style={styles.material}>
                  <TouchableOpacity
                    style={styles.materialMain} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`Edit ${name}`}
                    onPress={() => navigation.navigate('AddMaterial', { projectId, materialId: mat.id })}
                    onLongPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); handleRemoveMaterial(pm.id); }}
                  >
                    <Text style={styles.materialName}>{name}</Text>
                    <Text style={styles.quiet}>{[mat.color_name, spec].filter(Boolean).join(', ') || mat.material_type}</Text>
                  </TouchableOpacity>
                  <View style={styles.materialActions}>
                    <TouchableOpacity style={styles.used} onPress={() => openEditQuantity(pm)} accessibilityRole="button" accessibilityLabel={used ? `Used ${used}. Change` : 'Add amount used'}>
                      <Text style={styles.usedText}>{used ? `Used ${used}` : 'Add amount used'}</Text>
                    </TouchableOpacity>
                    <View style={styles.materialIcons}>
                      {!inStash && <IconButton icon="basket-outline" size={20} label={`Add ${name} to stash`} onPress={() => openAddToStash(mat)} />}
                      <IconButton
                        icon={mat.is_favorited ? 'heart' : 'heart-outline'} size={20} color={mat.is_favorited ? Colors.warning : Colors.textTertiary}
                        label={mat.is_favorited ? `Remove ${name} from favorites` : `Add ${name} to favorites`} onPress={() => toggleFavorite(mat)}
                      />
                      <IconButton icon="close" size={20} color={Colors.textTertiary} label={`Remove ${name} from project`} onPress={() => handleRemoveMaterial(pm.id)} />
                    </View>
                  </View>
                </View>
              );
            })}
            <Button label="Add material" icon="add" kind="quiet" onPress={() => navigation.navigate('AddMaterial', { projectId })} style={styles.addMaterial} />
          </View>

          <Button label="Delete project" kind="danger" onPress={handleDeleteProject} style={styles.delete} />
        </View>
      </ScrollView>

      <View style={[styles.floating, { top: Math.max(insets.top, 12) + 4 }]} pointerEvents="box-none">
        <IconButton icon="chevron-back" label="Back" onPress={() => navigation.goBack()} style={styles.floatingButton} />
        <View style={styles.floatingRight}>
          <IconButton icon="share-outline" label="Share" onPress={handleShareProject} style={styles.floatingButton} />
          <IconButton icon="pencil" size={19} label="Edit project" onPress={() => navigation.navigate('EditProject', { projectId })} style={styles.floatingButton} />
        </View>
      </View>

      <Sheet visible={!!editingPm} title="Amount used" onClose={() => setEditingPm(null)}>
        {editingPm && (
          <>
            <Text style={styles.sheetSubtitle}>{getMaterialTitle(editingPm.materials)}</Text>
            <Field label="Amount" value={editQtyValue} onChangeText={setEditQtyValue} placeholder="2.5" keyboardType="decimal-pad" autoFocus />
            {editingPm.materials.material_type === 'yarn' && (
              <View style={styles.units}>
                {(['skeins', 'grams', 'yards'] as const).map((unit) => (
                  <Chip key={unit} label={unit} active={editUsageUnit === unit} onPress={() => setEditUsageUnit(unit)} />
                ))}
              </View>
            )}
            <Button label="Save" onPress={saveEditQuantity} />
          </>
        )}
      </Sheet>

      <Sheet visible={!!stashMaterial} title="Add to stash" onClose={() => setStashMaterial(null)}>
        {stashMaterial && (
          <>
            <Text style={styles.sheetSubtitle}>{getMaterialTitle(stashMaterial)}</Text>
            {!isNeedleType(stashMaterial.material_type as MaterialType) && (
              <Field
                label={`How much do you have${stashUnit ? `, in ${stashUnit}` : ''}?`} value={stashQtyValue} onChangeText={setStashQtyValue}
                placeholder="2" keyboardType="decimal-pad" autoFocus
              />
            )}
            {stashMaterial.material_type === 'thread/floss' && (
              <View style={styles.units}>
                {(['skeins', 'cards'] as const).map((unit) => (
                  <Chip key={unit} label={unit} active={stashUnit === unit} onPress={() => setStashUnit(unit)} />
                ))}
              </View>
            )}
            <Button label="Add to stash" onPress={saveAddToStash} loading={savingStash} />
          </>
        )}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.background },
  photos: { backgroundColor: Colors.primaryUltraLight, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, overflow: 'hidden' },
  noPhoto: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  noPhotoMascot: { width: 130, height: 130, opacity: 0.6 },
  dots: { position: 'absolute', left: GUTTER, bottom: 26, flexDirection: 'row', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#FFFFFF99' },
  photoCount: { fontFamily: Fonts.bodyBold, fontSize: 14, color: Colors.white, backgroundColor: '#33251F99', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 11, overflow: 'hidden' },
  dotActive: { width: 22, backgroundColor: Colors.white },
  editPhotos: {
    position: 'absolute', right: GUTTER - 4, bottom: 14, minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14,
    borderRadius: Radius.pill, backgroundColor: '#FFFFFFEE',
  },
  editPhotosText: { fontFamily: Fonts.bodyBold, fontSize: 14, color: Colors.primary },
  floating: { position: 'absolute', left: GUTTER - 4, right: GUTTER - 4, flexDirection: 'row', justifyContent: 'space-between' },
  floatingRight: { flexDirection: 'row', gap: 10 },
  floatingButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFFEE' },

  body: { paddingHorizontal: GUTTER, paddingTop: Space.xl },
  title: Typography.pageTitle,
  tags: { flexDirection: 'row', gap: Space.sm, marginTop: 10 },
  gift: { marginTop: Space.xl, marginLeft: 2 },
  facts: { marginTop: Space.xl, gap: 10 },
  fact: { flexDirection: 'row', alignItems: 'baseline' },
  factLabel: { ...Typography.label, fontSize: 15, width: 92 },
  factValue: { ...Typography.body, flex: 1 },
  section: { marginTop: Space.xxl },
  sectionTitle: { ...Typography.sectionTitle, marginBottom: 6 },
  bodyText: Typography.body,
  quiet: { ...Typography.body, fontSize: 15, lineHeight: 21, color: Colors.textSecondary },

  material: { paddingVertical: Space.md, borderBottomWidth: 1, borderBottomColor: Colors.border },
  materialMain: { minHeight: 44, justifyContent: 'center' },
  materialName: { ...Typography.cardTitle, fontSize: 17, lineHeight: 22 },
  materialActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  materialIcons: { flexDirection: 'row', marginRight: -10 },
  used: { minHeight: 40, justifyContent: 'center', flexShrink: 1 },
  usedText: { fontFamily: Fonts.bodyBold, fontSize: 15, color: Colors.primary },
  addMaterial: { marginTop: Space.lg },
  delete: { marginTop: Space.xl },
  sheetSubtitle: { ...Typography.body, color: Colors.textSecondary, marginBottom: Space.lg },
  units: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, marginBottom: Space.xl },
});
