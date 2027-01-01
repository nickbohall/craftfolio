import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Button, EmptyState, IconButton, NavAction, NavBar, OptionRow, PickerField, Sheet, Tag } from '../../components/ui';
import { MaterialFields } from '../../components/materials/MaterialFields';
import { MaterialPicker } from '../../components/materials/MaterialPicker';
import { MaterialSwatch } from '../../components/materials/MaterialSwatch';
import { StashFields, SwitchRow } from '../../components/materials/StashAmount';
import { UseMaterial, UsedAmount } from '../../components/materials/UseMaterial';
import { NUMBER_ERROR, blankForm, buildMaterial, formFields, formFromRecord, stockBeforeUse, usedText, withScan, withType } from '../../components/materials/form';
import type { FieldKey, FormErrors, MaterialForm, MaterialRecord } from '../../components/materials/form';
import { mayReadLabels, readLabel, takeLabelPhoto } from '../../components/materials/scanLabel';
import { KeyboardSpace } from '../../components/KeyboardSpace';
import { Colors } from '../../constants/colors';
import { Fonts, GUTTER, Radius, Space, Typography } from '../../constants/typography';
import { useAuth } from '../../hooks/useAuth';
import { usePremium } from '../../hooks/usePremium';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { parseAmount } from '../../lib/forms';
import { MATERIAL_TYPES, materialLabel, typeGroup } from '../../lib/materialUtils';
import { addMaterialToProject, formatAmount, isCounted, removeMaterialUse, setMaterialUse, tidy, toStashUnit } from '../../lib/stash';
import type { UsageUnit } from '../../lib/stash';
import { supabase } from '../../lib/supabase';
import { isNeedleType } from '../../lib/validation';
import type { MaterialType } from '../../types/database';

type RootStackParamList = {
  AddMaterial: { projectId: string; materialId?: string };
  Upgrade: undefined;
};
type Props = NativeStackScreenProps<RootStackParamList, 'AddMaterial'>;

const OFFLINE = 'Check your connection and try again.';

/**
 * One go at saving something. Its ids are made here and kept until it succeeds, so trying again after a lost reply
 * finds what the first try saved instead of adding it twice.
 */
type Attempt = {
  materialId: string; linkId: string;
  /** The new material as last sent, with what is left of it. Set once it may exist. */
  sent: Record<string, unknown> | null;
  /** The project link may exist. */
  linkSent: boolean;
};
const newAttempt = (): Attempt => ({ materialId: Crypto.randomUUID(), linkId: Crypto.randomUUID(), sent: null, linkSent: false });

const formLabel = (f: MaterialForm) => materialLabel({ ...f, needle_size_mm: parseAmount(f.needle_size_mm) || null });

/** Saves a new material under its id, or updates it if an earlier try got through. */
async function writeMaterial(id: string, userId: string, row: Record<string, unknown>) {
  const { error } = await supabase.from('materials').insert({ ...row, id, user_id: userId } as any);
  if (!error) return;
  if (error.code !== '23505') throw error;
  const { error: failed } = await supabase.from('materials').update(row as any).eq('id', id);
  if (failed) throw failed;
}

/**
 * Tidies up after a try that failed and was given up on: it may have been saved in part. Best effort.
 * With `keep`, a material meant for the stash stays there.
 */
async function abandon({ materialId, linkId, sent, linkSent }: Attempt, projectId: string, keep = true) {
  try {
    if (linkSent) await removeMaterialUse(linkId, !sent);
    if (!sent) return;
    if (keep && projectId && sent.quantity_in_stash != null) {
      // They wanted it in the stash, so it stays, with the amount they said is left.
      await supabase.from('materials').update({ quantity_in_stash: sent.quantity_in_stash, stash_status: sent.stash_status } as any).eq('id', materialId);
    } else {
      await supabase.from('materials').delete().eq('id', materialId);
    }
  } catch {
    // Still offline. It stays under All, where it can be deleted.
  }
}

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
  const { width, fontScale } = useWindowDimensions();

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
  // One for the form and one for a material picked from the saved ones. Leaving with either unfinished tidies it up.
  const making = useRef<Attempt>(null as unknown as Attempt);
  making.current ??= newAttempt();
  const using = useRef<Attempt>(null as unknown as Attempt);
  using.current ??= newAttempt();
  useEffect(() => () => {
    if (making.current.sent || using.current.linkSent) tidy(Promise.all([abandon(making.current, projectId), abandon(using.current, projectId)]));
  }, [projectId]);

  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<MaterialRecord | null>(null);
  const [used, setUsed] = useState('');
  const [usedUnit, setUsedUnit] = useState<UsageUnit>('skeins');
  const [usedError, setUsedError] = useState<string | null>(null);

  const dirty = load === 'ready' && (!!picked || !!used.trim() || JSON.stringify(form) !== JSON.stringify(baseline));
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

  const type = MATERIAL_TYPES.find((t) => form.material_type && t.value === typeGroup(form.material_type));
  const several = bulk && !isNeedleType(form.material_type);
  /** The material being edited, as it was saved. */
  const name = formLabel(baseline);

  function setField(key: FieldKey, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    setMessage(null);
  }
  function setStash(next: MaterialForm) {
    setForm(next);
    setErrors((e) => ({ ...e, amount: undefined }));
    setMessage(null);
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
      if (!user || !(await mayReadLabels(user.id))) return;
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
    const { errors: found, values } = buildMaterial(form, saved, !!projectId);
    const amount = projectId && !editing && !isNeedleType(form.material_type) ? parseAmount(used) : null;
    const badAmount = amount === undefined || amount === 0;
    setErrors(found);
    setUsedError(badAmount ? NUMBER_ERROR : null);
    if (Object.keys(found).length > 0 || badAmount) {
      if (formFields(form).more.some((key) => found[key])) setShowMore(true);
      setMessage(found.blank ?? 'Check the fields marked in red.');
      return;
    }
    await run('Couldn’t save.', async () => {
      if (materialId) {
        const { error } = await supabase.from('materials').update(values as any).eq('id', materialId);
        if (error) throw error;
        return leave();
      }
      const attempt = making.current;
      // If an earlier try got as far as the project, undo that first: the stock below is what there was before any was used.
      if (attempt.linkSent) await removeMaterialUse(attempt.linkId, false);
      attempt.linkSent = false;
      attempt.sent = values;
      await writeMaterial(attempt.materialId, user.id, { ...values, ...stockBeforeUse(values, amount, usedUnit), is_favorited: favorite });
      if (projectId) {
        attempt.linkSent = true;
        const text = usedText(amount, usedUnit, { material_type: form.material_type, stash_unit: values.stash_unit as string | null });
        await addMaterialToProject(attempt.linkId, projectId, attempt.materialId, text);
      }
      making.current = newAttempt();
      if (!several) return leave();

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setUsed('');
      const next = { ...form, color_name: '', color_code: '', dye_lot: '', collection: '' };
      setForm(next);
      setBaseline(next);
      setScanned(false);
      const color = [form.color_code, form.color_name].map((s) => s.trim());
      if (type?.value !== 'thread/floss') color.reverse();
      setBulkSaved((b) => ({ name: color.filter(Boolean).join(' ') || formLabel(form), count: (b?.count ?? 0) + 1 }));
    });
  }

  /** Opens the saved materials. What a failed try half saved goes first (it is still in the form), so it can't be picked and then tidied away. */
  async function openPicker() {
    const attempt = making.current;
    if (busy.current) return;
    if (attempt.sent) {
      making.current = newAttempt();
      busy.current = true;
      setSaving(true);
      await abandon(attempt, projectId, false);
      busy.current = false;
      setSaving(false);
    }
    setPicking(true);
  }

  function pick(m: MaterialRecord | null) {
    abandon(using.current, projectId);
    using.current = newAttempt();
    setPicking(!m);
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
    const add = () => run('Couldn’t add it.', async () => {
      const attempt = using.current;
      const again = attempt.linkSent;
      const text = usedText(amount, usedUnit, picked);
      attempt.linkSent = true;
      await addMaterialToProject(attempt.linkId, projectId, picked.id, text);
      // An earlier try may have got through with a different amount.
      if (again) await setMaterialUse(attempt.linkId, text);
      using.current = newAttempt();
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
      if (error) return Alert.alert('Couldn’t update favorites', OFFLINE);
    }
    setFavorite(!favorite);
  }

  function confirmUnstash() {
    Alert.alert('Remove from stash?', `We’ll stop counting ${name}. You can still find it under All, and projects keep what they used.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove', style: 'destructive',
        onPress: () => run('Couldn’t remove it from your stash.', async () => {
          const { error } = await supabase.from('materials').update({ quantity_in_stash: null, stash_unit: null, stash_status: 'in_stash' }).eq('id', materialId!);
          if (error) throw error;
          if (!dirty) return leave();
          // Other changes are still waiting to be saved, so stay.
          const gone = { inStash: false, amount: '', unit: null, status: 'in_stash' as const };
          setForm((f) => ({ ...f, ...gone }));
          setBaseline((b) => ({ ...b, ...gone }));
        }),
      },
    ]);
  }

  async function confirmDelete() {
    const { data, error } = await supabase.from('project_materials').select('project_id').eq('material_id', materialId!);
    if (error) return Alert.alert('Couldn’t delete it', OFFLINE);
    const count = new Set(data.map((row) => row.project_id)).size;
    const places = [baseline.inStash && 'your stash', count > 0 && (count === 1 ? 'the project that uses it' : `the ${count} projects that use it`)].filter(Boolean).join(' and ');
    const justHere = projectId && count > 0 ? ' To take it off this project only, go back and remove it there.' : '';
    Alert.alert(`Delete ${name}?`, `${places ? `It will be gone from ${places}. ` : ''}This can’t be undone.${justHere}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: () => run('Couldn’t delete it.', async () => {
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
  const title = editing ? 'Edit material' : toStash ? 'Add to stash' : 'Add what you used';
  // The longest title needs room between the two sides of the bar; otherwise it goes at the top of the page.
  const titleBelow = !editing && !toStash && width < 350 * fontScale;

  return (
    <KeyboardSpace style={styles.container}>
      <NavBar
        title={titleBelow ? undefined : title}
        left={<NavAction label={bulkSaved && !dirty ? 'Done' : 'Cancel'} onPress={() => navigation.goBack()} />}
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
          {titleBelow && <Text style={styles.title} accessibilityRole="header">{title}</Text>}
          {picked ? (
            <>
              <UseMaterial
                material={picked} amount={used} unit={usedUnit} error={usedError} onUnit={setUsedUnit}
                onAmount={(v) => { setUsed(v); setUsedError(null); }} onChange={() => pick(null)}
              />
              {message && <Text style={styles.message}>{message}</Text>}
              <Button label="Add to project" onPress={saveUse} loading={saving} />
            </>
          ) : (
            <>
              <TouchableOpacity
                style={styles.scan} onPress={scan} disabled={scanning || saving} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Scan a label"
                accessibilityValue={{ text: scanning ? 'Reading the label' : scanned ? 'Filled in below. Check it over.' : undefined }}
              >
                {scanning ? <ActivityIndicator color={Colors.onLavender} style={styles.scanIcon} /> : <Ionicons name="camera" size={26} color={Colors.onLavender} style={styles.scanIcon} />}
                <View style={styles.scanWords}>
                  <Text style={styles.scanTitle}>{scanning ? 'Reading the label' : 'Scan a label'}</Text>
                  <Text style={styles.scanText}>{scanned ? 'Filled in below. Check it over.' : 'Take a photo and we’ll fill this in.'}</Text>
                </View>
                {!isPremium && <Tag label="Pro" tone="brand" style={styles.pro} />}
              </TouchableOpacity>

              {!editing && !toStash && (
                <TouchableOpacity style={styles.saved} onPress={openPicker} accessibilityRole="button" accessibilityLabel="Choose one I’ve saved">
                  <Ionicons name="basket-outline" size={22} color={Colors.primary} />
                  <Text style={styles.savedText}>Choose one I’ve saved</Text>
                  <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
                </TouchableOpacity>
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
                          <MaterialSwatch material={{ material_type: t.value }} color={Colors.primaryLight} />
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
                  {!editing && !toStash && (
                    <UsedAmount
                      type={type.value} stashUnit={form.unit} amount={used} unit={usedUnit} error={usedError}
                      onAmount={(v) => { setUsed(v); setUsedError(null); setMessage(null); }} onUnit={setUsedUnit}
                    />
                  )}
                  <StashFields form={form} error={errors.amount} onChange={setStash} optional={!toStash && !saved?.inStash} editing={editing} left={!editing && !toStash} />

                  {more.length > 0 && (
                    <TouchableOpacity
                      style={styles.more} onPress={() => setShowMore(!showMore)} accessibilityRole="button" accessibilityLabel="More details" accessibilityState={{ expanded: showMore }}
                    >
                      <Text style={styles.moreText}>More details</Text>
                      <Ionicons name={showMore ? 'chevron-up' : 'chevron-down'} size={18} color={Colors.primary} />
                    </TouchableOpacity>
                  )}
                  {showMore && <MaterialFields keys={more} form={form} errors={errors} onChange={setField} />}

                  {!editing && !isNeedleType(form.material_type) && <SwitchRow label="Add several colors" hint="Stay here after saving, ready for the next color" value={bulk} onChange={setBulk} />}
                  {bulkSaved && several && (
                    <View style={styles.bulkSaved} accessibilityLiveRegion="polite">
                      <Ionicons name="checkmark-circle" size={20} color={Colors.success} />
                      <Text style={styles.bulkSavedText}>
                        {bulkSaved.name} saved. {bulkSaved.count} {bulkSaved.count === 1 ? 'color' : 'colors'} so far.
                      </Text>
                    </View>
                  )}
                  {message && <Text style={styles.message}>{message}</Text>}
                  <Button
                    label={editing ? 'Save changes' : several ? 'Save and add another' : toStash ? 'Add to stash' : 'Add to project'}
                    onPress={save} loading={saving} disabled={scanning}
                  />
                </>
              )}
              {editing && (
                <View style={styles.last}>
                  {saved?.inStash && <Button label="Remove from stash" kind="link" onPress={confirmUnstash} disabled={saving} />}
                  <Button label="Delete material" kind="danger" onPress={confirmDelete} disabled={saving} />
                </View>
              )}
            </>
          )}
        </ScrollView>
      )}

      <Sheet visible={choosingType} title="Type" onClose={() => setChoosingType(false)}>
        {MATERIAL_TYPES.map((t) => <OptionRow key={t.value} label={t.label} selected={t === type} onPress={() => chooseType(t.value)} />)}
      </Sheet>
      <MaterialPicker visible={picking} userId={user?.id} onClose={() => setPicking(false)} onPick={pick} />
    </KeyboardSpace>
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
  title: { ...Typography.pageTitle, marginBottom: Space.lg },
  saved: {
    minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: Space.md, marginTop: -Space.sm, marginBottom: Space.sm, paddingHorizontal: Space.xs,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  savedText: { ...Typography.body, fontFamily: Fonts.bodyMedium, flex: 1 },
  question: { ...Typography.sectionTitle, marginTop: Space.sm, marginBottom: Space.md },
  types: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, marginBottom: Space.xl },
  type: {
    minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 9, paddingRight: 12, borderRadius: Radius.pill, borderWidth: 1.5,
    borderColor: Colors.border, backgroundColor: Colors.surface,
  },
  typeActive: { borderColor: Colors.primary, backgroundColor: Colors.primaryUltraLight },
  typeText: { fontFamily: Fonts.titleMedium, fontSize: 16, color: Colors.text },
  typeTextActive: { color: Colors.primary },
  more: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: Space.sm },
  moreText: { fontFamily: Fonts.bodyBold, fontSize: 16, color: Colors.primary },
  bulkSaved: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, marginBottom: Space.md },
  bulkSavedText: { ...Typography.body, color: Colors.success, flex: 1 },
  message: { ...Typography.body, color: Colors.error, marginBottom: Space.md },
  last: { marginTop: Space.md, gap: Space.xs },
});
