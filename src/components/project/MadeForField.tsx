import React, { useEffect, useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, View } from 'react-native';
import { GUTTER, Space } from '../../constants/typography';
import { useAuth } from '../../hooks/useAuth';
import { listPeople, personKey, type Person } from '../../lib/people';
import { supabase } from '../../lib/supabase';
import { Chip, Field } from '../ui';

const MOST = 6;

/** Everyone this person has made something for, apart from the project being edited. Empty if that can't be loaded. */
export function usePeople(exceptProjectId?: string): Person[] {
  const { user } = useAuth();
  const userId = user?.id;
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    if (!userId) return;
    let current = true;
    supabase.from('projects').select('id, made_for').eq('user_id', userId).not('made_for', 'is', null).then(({ data }) => {
      if (current && data) setPeople(listPeople(data.filter((p) => p.id !== exceptProjectId).map((p) => p.made_for)));
    });
    return () => { current = false; };
  }, [userId, exceptProjectId]);
  return people;
}

/** "Made for", with the people used before one tap away. */
export function MadeForField({ value, onChange, people }: { value: string; onChange: (value: string) => void; people: Person[] }) {
  const typed = personKey(value);
  const matches = people.filter((p) => p.key.startsWith(typed) && p.key !== typed).slice(0, MOST);
  return (
    <View style={styles.wrap}>
      <Field label="Made for" value={value} onChangeText={onChange} placeholder="Mom, a friend, yourself" autoCapitalize="words" containerStyle={styles.field} />
      {matches.length > 0 && (
        <ScrollView
          horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
          style={styles.row} contentContainerStyle={styles.chips} accessibilityLabel="People you’ve made things for"
        >
          {matches.map((p) => <Chip key={p.key} label={p.name} onPress={() => { Keyboard.dismiss(); onChange(p.name); }} />)}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: Space.lg },
  field: { marginBottom: 0 },
  // Runs to the screen's edges, so a cut-off name shows there is more to scroll to.
  row: { marginHorizontal: -GUTTER, marginTop: Space.sm },
  chips: { gap: Space.sm, paddingHorizontal: GUTTER },
});
