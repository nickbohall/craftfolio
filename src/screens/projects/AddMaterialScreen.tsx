import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Button, EmptyState, IconButton, NavAction, NavBar, OptionRow, PickerField, Sheet, Tag } from '../../components/ui';
import { MaterialFields } from '../../components/materials/MaterialFields';
import { MaterialPicker } from '../../components/materials/MaterialPicker';
import type { PickerSource } from '../../components/materials/MaterialPicker';
import { StashFields, SwitchRow } from '../../components/materials/StashAmount';
import { UseMaterial } from '../../components/materials/UseMaterial';
import { NUMBER_ERROR, blankForm, buildMaterial, formFields, formFromRecord, withScan, withType } from '../../components/materials/form';
import type { FieldKey, FormErrors, MaterialForm, MaterialRecord } from '../../components/materials/form';
import { readLabel, takeLabelPhoto } from '../../components/materials/scanLabel';
import { Colors } from '../../constants/colors';
import { Fonts, GUTTER, Radius, Space, Typography } from '../../constants/typography';
import { useAuth } from '../../hooks/useAuth';
import { usePremium } from '../../hooks/usePremium';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { parseAmount } from '../../lib/forms';
import { getMaterialBadgeColors } from '../../lib/materialColors';
import { MATERIAL_TYPES, typeGroup } from '../../lib/materialUtils';
import { addMaterialToProject, formatAmount, isCounted, quantityText, toStashUnit } from '../../lib/stash';
import type { UsageUnit } from '../../lib/stash';
import { supabase } from '../../lib/supabase';
import type { MaterialType } from '../../types/database';

type RootStackParamList = {
  AddMaterial: { projectId: string; materialId?: string };
  Upgrade: undefined;
};
type Props = NativeStackScreenProps<RootStackParamList, 'AddMaterial'>;

const OFFLINE = 'Check your connection and try again.';

/**
 * Three jobs, depending on where it was opened from:
 * the stash tab (add to the stash), a project (add or reuse a material), or an existing material (edit).
 */
export default function AddMaterialScreen({ route, navigation }: Props) {
  const { projectId, materialId } = route.params;
  const editing = !!materialId;
  const toStash = !projectId && !editing;
  const { user } = useAuth();
  const { isPremium, whenReady } = usePremium();
  const insets = useSafeAreaInsets();

  const [form, setForm] = useState<MaterialForm>(() => blankForm(toStash));
  // What the form looked like when it was last loaded or saved; anything else is an unsaved change.
  const [baseline, setBaseline] = useState(form);
  const saved = editing ? baseline : null;
  const [favorite, setFavorite] = useState(false);
  const [load, setLoad] = useState<'loading' | 'failed' | 'ready'>(editing ? 'loading' : 'ready');

  const [errors, setErrors] = useState<FormErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [choosingType, setChoosingType] = useState(false);

  const [bulk, setBulk] = useState(false);
  const [bulkSaved, setBulkSaved] = useState<{ name: string; count: number } | null>(null);
  // Set when the material was saved but not yet added to the project, so trying again doesn't make a second one.
  const createdId = useRef<string | null>(null);

  const [picker, setPicker] = useState<PickerSource | null>(null);
  const [lastPicker, setLastPicker] = useState<PickerSource>('stash');
  const [picked, setPicked] = useState<MaterialRecord | null>(null);
  const [used, setUsed] = useState('');
  const [usedUnit, setUsedUnit] = useState<UsageUnit>('skeins');
  const [usedError, setUsedError] = useState<string | null>(null);

  const dirty = load === 'ready' && (!!picked || JSON.stringify(form) !== JSON.stringify(baseline));
  const allowNavigation = useUnsavedChanges(dirty, saving);

  const fetchMaterial = useCallback(async () => {
    if (!materialId) return;
    setLoad('loading');
    const { data, error } = await supabase.from('materials').select('*').eq('id', materialId).single();
    if (error || !data) return setLoad('failed');
    const loaded = formFromRecord(data as MaterialRecord);
    setForm(loaded);
    setBaseline(loaded);
    setFavorite(!!data.is_favorited);
    setShowMore(formFields(loaded).more.some((key) => loaded[key]));
    setLoad('ready');
  }, [materialId]);
  useEffect(() => { fetchMaterial(); }, [fetchMaterial]);

  /** Runs one write at a time. The screen stays put, and usable, if it fails. */
  async function run(failure: string, write: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setMessage(null);
    try {
      await write();
    } catch {
      setMessage(`${failure} ${OFFLINE}`);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  function leave() {
    allowNavigation();
    navigation.goBack();
  }

  function setField(key: FieldKey, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }
  function setStash(next: MaterialForm) {
    setForm(next);
    setErrors((e) => ({ ...e, amount: undefined }));
  }
  function chooseType(type: MaterialType) {
    setForm((f) => withType(f, type, saved));
    setErrors({});
    setMessage(null);
    setChoosingType(false);
  }

  async function scan() {
    if (!(await whenReady())) return navigation.navigate('Upgrade');
    try {
      const photo = await takeLabelPhoto();
      if (!photo) return;
      setScanning(true);
      setScanned(false);
      const result = await readLabel(photo);
      if (!result || Object.values(result).every((v) => v == null)) return;
      setForm((f) => withScan(f, result, saved));
      setErrors({});
      setShowMore(true);
      setScanned(true);
    } catch {
      // A scan that doesn't work is not an error: they type it in instead.
    } finally {
      setScanning(false);
    }
  }

  async function save() {
    if (!user || !form.material_type) return;
    const { errors: found, values } = buildMaterial(form, saved);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      if (formFields(form).more.some((key) => found[key])) setShowMore(true);
      setMessage('Check the fields marked in red.');
      return;
    }
    await run('Could not save.', async () => {
      if (materialId) {
        const { error } = await supabase.from('materials').update(values as any).eq('id', materialId);
        if (error) throw error;
        return leave();
      }
      const row = { ...values, is_favorited: favorite } as any;
      if (createdId.current) {
        const { error } = await supabase.from('materials').update(row).eq('id', createdId.current);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from('materials').insert({ ...row, user_id: user.id }).select('id').single();
        if (error) throw error;
        createdId.current = data.id;
      }
      if (projectId) await addMaterialToProject(Crypto.randomUUID(), projectId, createdId.current!, null);
      createdId.current = null;
      if (!bulk) return leave();

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const next = { ...form, color_name: '', color_code: '', dye_lot: '', collection: '' };
      setForm(next);
      setBaseline(next);
      setScanned(false);
      setBulkSaved((b) => ({ name: [form.color_name, form.color_code].map((s) => s.trim()).filter(Boolean).join(', '), count: (b?.count ?? 0) + 1 }));
    });
  }

  function openPicker(source: PickerSource) {
    setLastPicker(source);
    setPicker(source);
  }
  function pick(m: MaterialRecord) {
    setPicker(null);
    setPicked(m);
    setUsed('');
    setUsedUnit('skeins');
    setUsedError(null);
    setMessage(null);
  }
  async function saveUse() {
    if (!picked) return;
    const amount = parseAmount(used);
    if (amount === undefined || amount === 0) return setUsedError(NUMBER_ERROR);
    const add = () => run('Could not add it.', async () => {
      await addMaterialToProject(Crypto.randomUUID(), projectId, picked.id, quantityText(amount, usedUnit, picked.material_type));
      leave();
    });
    const have = picked.quantity_in_stash ?? 0;
    const needed = amount && isCounted(picked) ? toStashUnit(amount, usedUnit, picked) : null;
    if (needed == null || needed <= have) return add();
    Alert.alert('That’s more than you have', `Your stash has ${formatAmount(have, picked.stash_unit)}. Adding this will take it to 0.`, [
      { text: 'Change amount', style: 'cancel' },
      { text: 'Add anyway', onPress: add },
    ]);
  }

  async function toggleFavorite() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (materialId) {
      const { error } = await supabase.from('materials').update({ is_favorited: !favorite }).eq('id', materialId);
      if (error) return Alert.alert('Could not update favorites', OFFLINE);
    }
    setFavorite(!favorite);
  }

  async function confirmDelete() {
    const { data, error } = await supabase.from('project_materials').select('project_id').eq('material_id', materialId!);
    if (error) return Alert.alert('Could not delete', OFFLINE);
    const projects = new Set(data.map((row) => row.project_id)).size;
    const warning = projects === 0 ? '' : ` It will also be removed from ${projects === 1 ? '1 project that uses it' : `${projects} projects that use it`}.`;
    Alert.alert('Delete this material?', `This can’t be undone.${warning}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: () => run('Could not delete.', async () => {
          // Its project links go with it (on delete cascade).
          const { error: failed } = await supabase.from('materials').delete().eq('id', materialId!);
          if (failed) throw failed;
          leave();
        }),
      },
    ]);
  }

  const { main, more } = formFields(form);
  const ready = load === 'ready';
  const title = editing ? 'Edit material' : toStash ? 'Add to stash' : 'Add material';
  const type = MATERIAL_TYPES.find((t) => form.material_type && t.value === typeGroup(form.material_type));

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <NavBar
        title={title}
        left={<NavAction label="Cancel" onPress={() => navigation.goBack()} />}
        right={ready && !picked && (
          <IconButton
            icon={favorite ? 'heart' : 'heart-outline'} color={favorite ? Colors.warning : Colors.textSecondary}
            label={favorite ? 'Remove from favorites' : 'Add to favorites'} onPress={toggleFavorite}
          />
        )}
      />
      {load === 'loading' && <ActivityIndicator size="large" color={Colors.primary} style={styles.loading} />}
      {load === 'failed' && (
        <EmptyState title="Couldn’t load this material" text="It may have been deleted, or you might be offline." action="Try again" onAction={fetchMaterial} />
      )}
      {ready && (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Space.xxl }]} keyboardShouldPersistTaps="handled">
          {picked ? (
            <>
              <UseMaterial
                material={picked} amount={used} unit={usedUnit} error={usedError} onUnit={setUsedUnit}
                onAmount={(v) => { setUsed(v); setUsedError(null); }} onChange={() => { setPicked(null); setMessage(null); openPicker(lastPicker); }}
              />
              {message && <Text style={styles.message}>{message}</Text>}
              <Button label="Add to project" onPress={saveUse} loading={saving} />
            </>
          ) : (
            <>
              <TouchableOpacity style={styles.scan} onPress={scan} disabled={scanning || saving} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Scan a label">
                {scanning ? <ActivityIndicator color={Colors.onLavender} style={styles.scanIcon} /> : <Ionicons name="camera" size={26} color={Colors.onLavender} style={styles.scanIcon} />}
                <View style={styles.scanWords}>
                  <Text style={styles.scanTitle}>{scanning ? 'Reading the label' : 'Scan a label'}</Text>
                  <Text style={styles.scanText}>{scanned ? 'Filled in below. Check it over.' : 'Take a photo and we’ll fill this in.'}</Text>
                </View>
                {!isPremium && <Tag label="Pro" tone="brand" style={styles.pro} />}
              </TouchableOpacity>

              {!editing && !toStash && (
                <View style={styles.shortcuts}>
                  <Shortcut icon="basket-outline" label="Add from stash" onPress={() => openPicker('stash')} />
                  <Shortcut icon="heart-outline" label="Pick from favorites" onPress={() => openPicker('favorites')} />
                </View>
              )}

              {editing ? (
                <PickerField label="Type" value={type?.label} placeholder="Choose" onPress={() => setChoosingType(true)} />
              ) : (
                <>
                  <Text style={styles.question}>What is it?</Text>
                  <View style={styles.types}>
                    {MATERIAL_TYPES.map((t) => {
                      const active = t === type;
                      return (
                        <TouchableOpacity
                          key={t.value} style={[styles.type, active && styles.typeActive]} onPress={() => chooseType(t.value)} activeOpacity={0.7}
                          accessibilityRole="button" accessibilityLabel={t.label} accessibilityState={{ selected: active }}
                        >
                          <View style={[styles.dot, { backgroundColor: getMaterialBadgeColors(t.value).text }]} />
                          <Text style={[styles.typeText, active && styles.typeTextActive]}>{t.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              )}

              {type && (
                <>
                  <MaterialFields keys={main} form={form} errors={errors} onChange={setField} />
                  <StashFields form={form} error={errors.amount} onChange={setStash} optional={!toStash} editing={editing} />

                  {more.length > 0 && (
                    <TouchableOpacity
                      style={styles.more} onPress={() => setShowMore(!showMore)} accessibilityRole="button" accessibilityLabel="More details" accessibilityState={{ expanded: showMore }}
                    >
                      <Text style={styles.moreText}>More details</Text>
                      <Ionicons name={showMore ? 'chevron-up' : 'chevron-down'} size={18} color={Colors.primary} />
                    </TouchableOpacity>
                  )}
                  {showMore && <MaterialFields keys={more} form={form} errors={errors} onChange={setField} />}

                  {!editing && <SwitchRow label="Add several colors" hint="Stay here after saving, ready for the next color" value={bulk} onChange={setBulk} />}
                  {bulkSaved && bulk && (
                    <View style={styles.bulkSaved} accessibilityLiveRegion="polite">
                      <Ionicons name="checkmark-circle" size={20} color={Colors.success} />
                      <Text style={styles.bulkSavedText}>
                        Saved{bulkSaved.name ? ` ${bulkSaved.name}` : ''}. {bulkSaved.count} added so far.
                      </Text>
                    </View>
                  )}
                  {message && <Text style={styles.message}>{message}</Text>}
                  <Button
                    label={editing ? 'Save changes' : bulk ? 'Save and add another' : toStash ? 'Add to stash' : 'Add to project'}
                    onPress={save} loading={saving} disabled={scanning}
                  />
                </>
              )}
              {editing && <Button label="Delete material" kind="danger" onPress={confirmDelete} disabled={saving} style={styles.delete} />}
            </>
          )}
        </ScrollView>
      )}

      <Sheet visible={choosingType} title="Type" onClose={() => setChoosingType(false)}>
        {MATERIAL_TYPES.map((t) => <OptionRow key={t.value} label={t.label} selected={t === type} onPress={() => chooseType(t.value)} />)}
      </Sheet>
      <MaterialPicker source={picker} userId={user?.id} onClose={() => setPicker(null)} onPick={pick} />
    </KeyboardAvoidingView>
  );
}

function Shortcut({ icon, label, onPress }: { icon: 'basket-outline' | 'heart-outline'; label: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.shortcut} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={21} color={Colors.primary} />
      <Text style={styles.shortcutText}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  loading: { flex: 1 },
  content: { paddingHorizontal: GUTTER, paddingTop: Space.xs },
  scan: { flexDirection: 'row', alignItems: 'center', gap: Space.md, padding: Space.lg, borderRadius: Radius.lg, backgroundColor: Colors.primaryLight, marginBottom: Space.lg },
  scanIcon: { width: 28 },
  scanWords: { flex: 1 },
  scanTitle: { ...Typography.button, color: Colors.onLavender },
  scanText: { ...Typography.cardSubtitle, color: Colors.onLavender },
  pro: { alignSelf: 'center' },
  shortcuts: { marginTop: -Space.sm, marginBottom: Space.sm },
  shortcut: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: Space.md, paddingHorizontal: Space.xs, borderBottomWidth: 1, borderBottomColor: Colors.border },
  shortcutText: { ...Typography.body, fontFamily: Fonts.bodyMedium, flex: 1 },
  question: { ...Typography.sectionTitle, marginTop: Space.sm, marginBottom: Space.md },
  types: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: Space.xl },
  type: {
    minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 16, borderRadius: Radius.pill, borderWidth: 1.5,
    borderColor: Colors.border, backgroundColor: Colors.surface,
  },
  typeActive: { borderColor: Colors.primary, backgroundColor: Colors.primaryUltraLight },
  dot: { width: 14, height: 14, borderRadius: 7 },
  typeText: { fontFamily: Fonts.titleMedium, fontSize: 16, color: Colors.text },
  typeTextActive: { color: Colors.primary },
  more: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: Space.sm },
  moreText: { fontFamily: Fonts.bodyBold, fontSize: 16, color: Colors.primary },
  bulkSaved: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, marginBottom: Space.md },
  bulkSavedText: { ...Typography.body, color: Colors.success, flex: 1 },
  message: { ...Typography.body, color: Colors.error, marginBottom: Space.md },
  delete: { marginTop: Space.md },
});
