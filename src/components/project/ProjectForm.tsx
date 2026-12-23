import React, { useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../constants/colors';
import { GUTTER, Space, Typography } from '../../constants/typography';
import { parseAmount } from '../../lib/forms';
import { validateProjectDetails } from '../../lib/validation';
import { Button, Chip, Field, NavAction, NavBar, STATUS } from '../ui';
import { CraftField, type Craft } from './CraftField';
import { DateField } from './DateField';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';

export type ProjectFormValues = {
  title: string; craft: Craft | null; madeFor: string; status: string;
  /** YYYY-MM-DD */
  dateStarted: string | null; dateCompleted: string | null;
  hours: string; patternName: string; patternDesigner: string; patternSource: string; notes: string; isShareable: boolean;
};

export const EMPTY_PROJECT: ProjectFormValues = {
  title: '', craft: null, madeFor: '', status: 'in_progress', dateStarted: null, dateCompleted: null,
  hours: '', patternName: '', patternDesigner: '', patternSource: '', notes: '', isShareable: false,
};

type Errors = { title?: string; dates?: string; hours?: string };

function findErrors(v: ProjectFormValues): Errors {
  return {
    title: validateProjectDetails(v.title) ? 'Give your project a title.' : undefined,
    dates: v.dateStarted && v.dateCompleted && v.dateCompleted < v.dateStarted ? 'This is before the day you started.' : undefined,
    hours: parseAmount(v.hours) === undefined ? 'Use a number of hours, like 4.5.' : undefined,
  };
}

function toRow(v: ProjectFormValues) {
  return {
    title: v.title.trim(),
    craft_type_id: v.craft?.id ?? null,
    made_for: v.madeFor.trim() || null,
    status: v.status,
    date_started: v.dateStarted,
    date_completed: v.dateCompleted,
    hours_logged: parseAmount(v.hours) ?? null,
    technique_notes: v.notes.trim() || null,
    pattern_source: v.patternSource.trim() || null,
    pattern_name: v.patternName.trim() || null,
    pattern_designer: v.patternDesigner.trim() || null,
    is_shareable: v.isShareable,
  };
}
export type ProjectRow = ReturnType<typeof toRow>;

type Props = {
  screenTitle: string;
  initial: ProjectFormValues;
  /** Saves the project. Resolves to a plain-words message if it failed, or null. */
  onSave: (row: ProjectRow) => Promise<string | null>;
  onSaved: () => void;
  /** Adds a save button under the form. */
  submitLabel?: string;
};

/** The whole add or edit screen for a project's details. */
export function ProjectForm({ screenTitle, initial, onSave, onSaved, submitLabel }: Props) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [baseline] = useState(initial);
  const [values, setValues] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  // The status before a finish date changed it, so clearing the date can put it back.
  const [statusBefore, setStatusBefore] = useState<string | null>(null);

  const scroll = useRef<ScrollView>(null);
  const positions = useRef<Record<string, number>>({});
  const titleInput = useRef<TextInput>(null);
  const hoursInput = useRef<TextInput>(null);
  const busy = useRef(false);

  const dirty = (Object.keys(baseline) as (keyof ProjectFormValues)[]).some((k) => (
    k === 'craft' ? values.craft?.id !== baseline.craft?.id : values[k] !== baseline[k]
  ));
  const allowNavigation = useUnsavedChanges(dirty, saving);

  const set = (change: Partial<ProjectFormValues>) => setValues((prev) => ({ ...prev, ...change }));
  const errors = findErrors(values);
  const track = (key: string) => (e: { nativeEvent: { layout: { y: number } } }) => { positions.current[key] = e.nativeEvent.layout.y; };

  function setFinished(date: string | null) {
    const open = values.status === 'not_started' || values.status === 'in_progress';
    if (date && open) {
      setStatusBefore(values.status);
      set({ dateCompleted: date, status: 'completed' });
    } else if (!date && statusBefore) {
      setStatusBefore(null);
      set({ dateCompleted: null, status: statusBefore });
    } else set({ dateCompleted: date });
  }

  async function save() {
    if (busy.current) return;
    setTried(true);
    const first = (['title', 'dates', 'hours'] as const).find((k) => errors[k]);
    if (first) {
      scroll.current?.scrollTo({ y: Math.max(0, (positions.current[first] ?? 0) - Space.lg), animated: true });
      if (first === 'title') titleInput.current?.focus();
      if (first === 'hours') hoursInput.current?.focus();
      return;
    }
    busy.current = true;
    setSaving(true);
    const problem = await onSave(toRow(values)).catch(() => 'Check your connection and try again.');
    if (problem === null) {
      allowNavigation();
      onSaved();
      return;
    }
    busy.current = false;
    setSaving(false);
    Alert.alert('Your project wasn’t saved', problem);
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <NavBar
        title={screenTitle}
        left={<NavAction label="Cancel" onPress={() => navigation.goBack()} disabled={saving} />}
        right={<NavAction label={saving ? 'Saving…' : 'Save'} strong onPress={save} disabled={saving} />}
      />
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Space.xxl }]}>
        <View pointerEvents={saving ? 'none' : 'auto'}>
          <View onLayout={track('title')}>
            <Field ref={titleInput} label="Title" value={values.title} onChangeText={(title) => set({ title })} placeholder="What did you make?" error={tried ? errors.title : null} />
          </View>
          <CraftField value={values.craft} onChange={(craft) => set({ craft })} />
          <Field label="Made for" value={values.madeFor} onChangeText={(madeFor) => set({ madeFor })} placeholder="Mom, a friend, yourself" />

          <Text style={styles.label}>Status</Text>
          <View style={styles.chips}>
            {Object.entries(STATUS).map(([value, { label }]) => (
              <Chip key={value} label={label} active={values.status === value} onPress={() => { setStatusBefore(null); set({ status: value }); }} />
            ))}
          </View>
          {statusBefore && <Text style={styles.statusNote}>Marked finished because you added a finish date.</Text>}

          <View style={styles.dates} onLayout={track('dates')}>
            <DateField label="Started" value={values.dateStarted} onChange={(dateStarted) => set({ dateStarted })} />
            <DateField label="Finished" value={values.dateCompleted} onChange={setFinished} error={errors.dates} />
          </View>

          <Text style={styles.section} accessibilityRole="header">More details</Text>
          <View onLayout={track('hours')}>
            <Field
              ref={hoursInput} label="Hours spent" value={values.hours} onChangeText={(hours) => set({ hours })} placeholder="4.5" keyboardType="decimal-pad"
              error={tried ? errors.hours : null}
            />
          </View>
          <Field label="Pattern name" value={values.patternName} onChangeText={(patternName) => set({ patternName })} placeholder="Cozy Cable Cardigan" />
          <Field label="Pattern designer" value={values.patternDesigner} onChangeText={(patternDesigner) => set({ patternDesigner })} placeholder="Andrea Mowry" />
          <Field label="Where the pattern is from" value={values.patternSource} onChangeText={(patternSource) => set({ patternSource })} placeholder="A link, book or shop" autoCapitalize="none" />
          <Field label="Notes" value={values.notes} onChangeText={(notes) => set({ notes })} placeholder="Changes you made, tips for next time" multiline />

          <Text style={styles.section} accessibilityRole="header">Who can see this</Text>
          <View style={styles.visibility}>
            <View style={styles.visibilityText}>
              <Text style={styles.visibilityTitle}>{values.isShareable ? 'Public' : 'Private'}</Text>
              <Text style={styles.visibilityHint}>
                {values.isShareable
                  ? 'Anyone with the link can see the photos, notes, materials and who it was made for. It also appears on your portfolio page.'
                  : 'Only you can see this. If you make it public, anyone with the link can see the photos, notes, materials and who it was made for.'}
              </Text>
            </View>
            <Switch
              value={values.isShareable} onValueChange={(isShareable) => set({ isShareable })} accessibilityLabel="Make this project public"
              trackColor={{ false: Colors.borderStrong, true: Colors.primary }} thumbColor={Colors.white}
            />
          </View>
          {submitLabel && <Button label={submitLabel} onPress={save} loading={saving} style={styles.submit} />}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { paddingHorizontal: GUTTER, paddingTop: Space.sm },
  label: { ...Typography.label, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  statusNote: { ...Typography.small, marginTop: Space.sm },
  dates: { marginTop: Space.lg },
  section: { ...Typography.sectionTitle, marginTop: Space.lg, marginBottom: Space.md },
  visibility: { flexDirection: 'row', alignItems: 'center', gap: Space.lg, minHeight: 44 },
  visibilityText: { flex: 1 },
  visibilityTitle: { ...Typography.cardTitle, marginBottom: 2 },
  visibilityHint: { ...Typography.small, fontSize: 14, lineHeight: 20 },
  submit: { marginTop: Space.xxl },
});
