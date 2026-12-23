import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ProjectForm, type ProjectFormValues, type ProjectRow, type SaveProblem } from '../../components/project/ProjectForm';
import { EmptyState, NavAction, NavBar } from '../../components/ui';
import { Colors } from '../../constants/colors';
import { supabase } from '../../lib/supabase';

type RootStackParamList = { EditProject: { projectId: string } };
type Props = NativeStackScreenProps<RootStackParamList, 'EditProject'>;

export default function EditProjectScreen({ route, navigation }: Props) {
  const { projectId } = route.params;
  const [initial, setInitial] = useState<ProjectFormValues | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const { data: p } = await (supabase.from('projects') as any)
      .select('title, craft_type_id, made_for, date_started, date_completed, status, hours_logged, technique_notes, pattern_source, pattern_name, pattern_designer, is_shareable, craft_types(name)')
      .eq('id', projectId)
      .single();
    if (!p) {
      setFailed(true);
      return;
    }
    setInitial({
      title: p.title ?? '',
      craft: p.craft_type_id ? { id: p.craft_type_id, name: p.craft_types?.name ?? null } : null,
      madeFor: p.made_for ?? '',
      status: p.status ?? 'completed',
      dateStarted: p.date_started,
      dateCompleted: p.date_completed,
      hours: p.hours_logged != null ? String(p.hours_logged) : '',
      patternName: p.pattern_name ?? '',
      patternDesigner: p.pattern_designer ?? '',
      patternSource: p.pattern_source ?? '',
      notes: p.technique_notes ?? '',
      isShareable: p.is_shareable ?? false,
    });
  }, [projectId]);
  useEffect(() => { load(); }, [load]);

  /** Sends only what was changed here, so this copy can't undo something newer from another device. */
  async function save(_row: ProjectRow, changed: Partial<ProjectRow>): Promise<SaveProblem | null> {
    // Asking for the row back shows whether anything was really updated.
    const { data, error } = await supabase.from('projects').update(changed).eq('id', projectId).select('id');
    if (error) {
      // No code means no answer from the server. The changes may be there all the same.
      const { data: now, error: unread } = error.code ? { data: null, error: null } : await (supabase.from('projects') as any).select(Object.keys(changed).join(', ')).eq('id', projectId).maybeSingle();
      if (now && Object.entries(changed).every(([key, value]) => now[key] === value)) return null;
      if (unread) return { title: 'Your changes may have been saved', text: 'The connection dropped before we could check. They’re still here, so tap Save to try again.' };
      return 'Your changes are still here. Check your connection and try again.';
    }
    return data.length ? null : 'It may have been deleted on another device.';
  }

  if (initial) return <ProjectForm screenTitle="Edit project" initial={initial} projectId={projectId} onSave={save} onSaved={() => navigation.goBack()} />;

  return (
    <View style={styles.container}>
      <NavBar title="Edit project" left={<NavAction label="Cancel" onPress={() => navigation.goBack()} />} />
      {failed
        ? <EmptyState title="Can’t open this project" text="It may have been deleted, or you might be offline." action="Try again" onAction={load} />
        : <ActivityIndicator size="large" color={Colors.primary} style={styles.loading} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  loading: { flex: 1 },
});
