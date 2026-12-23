import React, { useRef, useState } from 'react';
import { Alert, Image, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../constants/colors';
import { GUTTER, Radius, Space, Typography } from '../../constants/typography';
import { parseAmount, toDateString } from '../../lib/forms';
import { personKey } from '../../lib/people';
import { validateProjectDetails } from '../../lib/validation';
import { Button, Chip, Field, NavAction, NavBar, STATUS } from '../ui';
import { CraftField, type Craft } from './CraftField';
import { DateField, DayPicker } from './DateField';
import { MadeForField, usePeople } from './MadeForField';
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

/** What went wrong, in plain words. A title replaces “Your project wasn’t saved” when that may not be true. */
export type SaveProblem = string | {
  title: string; text: string;
  /** Another way forward. `prepare` runs, then the form saves again. */
  instead?: { label: string; prepare: () => void };
};

const isOpen = (status: string) => status === 'not_started' || status === 'in_progress';

type Props = {
  screenTitle: string;
  /** Shows the title large above the form, next to this photo, instead of in the bar. */
  intro?: { cover?: string };
  initial: ProjectFormValues;
  /** The project being edited. */
  projectId?: string;
  /** Saves the project. `changed` holds only what differs from `initial`. Resolves to the problem, or null if it worked. */
  onSave: (row: ProjectRow, changed: Partial<ProjectRow>) => Promise<SaveProblem | null>;
  onSaved: () => void;
  /** Adds a save button under the form. */
  submitLabel?: string;
};

/** The whole add or edit screen for a project's details. */
export function ProjectForm({ screenTitle, intro, initial, projectId, onSave, onSaved, submitLabel }: Props) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [baseline] = useState(initial);
  const [values, setValues] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  // The status before a finish date changed it, so clearing the date can put it back.
  const [statusBefore, setStatusBefore] = useState<string | null>(null);
  // "When did you finish it?" After "Not sure" it isn't asked again.
  const [askFinish, setAskFinish] = useState<'later' | 'now' | 'never'>('later');
  // The finish date taken off when a project was reopened, in case they change their mind.
  const takenOff = useRef<string | null>(null);
  const [pickingFinish, setPickingFinish] = useState(false);
  const people = usePeople(projectId);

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

  function chooseStatus(status: string) {
    setStatusBefore(null);
    let { dateCompleted } = values;
    if (isOpen(status) && dateCompleted) {
      takenOff.current = dateCompleted;
      dateCompleted = null;
    } else if (!isOpen(status)) dateCompleted ??= takenOff.current;
    set({ status, dateCompleted });
    setAskFinish((ask) => (ask === 'never' ? ask : status === 'completed' && !dateCompleted ? 'now' : 'later'));
  }

  function setFinished(date: string | null) {
    takenOff.current = null;
    if (date) setAskFinish((ask) => (ask === 'now' ? 'later' : ask));
    if (date && isOpen(values.status)) {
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
    const row = toRow(values);
    const before = toRow(baseline);
    if (personKey(row.made_for) !== personKey(before.made_for)) {
      // "mom" joins the "Mom" they already have. Respelling the same person is left as typed.
      row.made_for = people.find((p) => p.key === personKey(row.made_for))?.name ?? row.made_for;
    }
    const changed = Object.fromEntries(Object.entries(row).filter(([key, value]) => value !== before[key as keyof ProjectRow])) as Partial<ProjectRow>;
    if (!Object.keys(changed).length) {
      allowNavigation();
      onSaved();
      return;
    }
    busy.current = true;
    setSaving(true);
    const problem = await onSave(row, changed).catch(() => 'Check your connection and try again.');
    if (problem === null) {
      allowNavigation();
      onSaved();
      return;
    }
    busy.current = false;
    setSaving(false);
    if (typeof problem === 'string') Alert.alert('Your project wasn’t saved', problem);
    else {
      const { title, text, instead } = problem;
      Alert.alert(title, text, instead && [
        { text: 'Not now', style: 'cancel' },
        { text: instead.label, onPress: () => { instead.prepare(); save(); } },
      ]);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <NavBar
        title={intro ? undefined : screenTitle}
        left={<NavAction label="Cancel" onPress={() => navigation.goBack()} disabled={saving} />}
        right={<NavAction label={saving ? 'Saving…' : 'Save'} strong onPress={save} disabled={saving} />}
      />
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Space.xxl }]}>
        <View pointerEvents={saving ? 'none' : 'auto'}>
          {intro && (
            <View style={styles.intro}>
              {!!intro.cover && <Image source={{ uri: intro.cover }} style={styles.introPhoto} accessible={false} />}
              <Text style={styles.introTitle} accessibilityRole="header">{screenTitle}</Text>
            </View>
          )}
          <View onLayout={track('title')}>
            <Field ref={titleInput} label="Title" value={values.title} onChangeText={(title) => set({ title })} placeholder="What did you make?" error={tried ? errors.title : null} />
          </View>
          <CraftField value={values.craft} onChange={(craft) => set({ craft })} />
          <MadeForField value={values.madeFor} onChange={(madeFor) => set({ madeFor })} people={people} />

          <Text style={styles.label}>Status</Text>
          <View style={styles.chips}>
            {Object.entries(STATUS).map(([value, { label }]) => (
              <Chip key={value} label={label} active={values.status === value} onPress={() => chooseStatus(value)} />
            ))}
          </View>
          {statusBefore && <Text style={styles.statusNote}>Marked finished because you added a finish date.</Text>}
          {askFinish === 'now' && (
            <View style={styles.ask}>
              <Text style={styles.askTitle}>When did you finish it?</Text>
              <View style={styles.chips}>
                <Chip label="Today" onPress={() => setFinished(toDateString(new Date()))} />
                <Chip label="Pick a day" onPress={() => { Keyboard.dismiss(); setPickingFinish(true); }} />
                <Chip label="Not sure" onPress={() => setAskFinish('never')} />
              </View>
            </View>
          )}
          <DayPicker open={pickingFinish} title="When did you finish it?" value={null} onPick={setFinished} onClose={() => setPickingFinish(false)} />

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
          <Field label="Pattern name" value={values.patternName} onChangeText={(patternName) => set({ patternName })} placeholder="Name on the pattern" />
          <Field label="Pattern designer" value={values.patternDesigner} onChangeText={(patternDesigner) => set({ patternDesigner })} placeholder="Who wrote it" />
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
  intro: { flexDirection: 'row', alignItems: 'center', gap: Space.lg, marginBottom: Space.xl },
  introPhoto: { width: 68, height: 68, borderRadius: Radius.md, backgroundColor: Colors.surfaceElevated, transform: [{ rotate: '-3deg' }] },
  introTitle: { ...Typography.pageTitle, flex: 1 },
  label: { ...Typography.label, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  statusNote: { ...Typography.small, marginTop: Space.sm },
  ask: { marginTop: Space.md, padding: Space.lg, gap: Space.md, borderRadius: Radius.lg, backgroundColor: Colors.primaryUltraLight },
  askTitle: { ...Typography.cardTitle, color: Colors.onLavender },
  dates: { marginTop: Space.lg },
  section: { ...Typography.sectionTitle, marginTop: Space.lg, marginBottom: Space.md },
  visibility: { flexDirection: 'row', alignItems: 'center', gap: Space.lg, minHeight: 44 },
  visibilityText: { flex: 1 },
  visibilityTitle: { ...Typography.cardTitle, marginBottom: 2 },
  visibilityHint: { ...Typography.small, fontSize: 14, lineHeight: 20 },
  submit: { marginTop: Space.xxl },
});
