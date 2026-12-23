import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { Colors } from '../../constants/colors';
import { Fonts, Space } from '../../constants/typography';
import { supabase } from '../../lib/supabase';

/** The three ways to look at saved materials, on the Stash tab and when choosing one for a project. */
export type MaterialView = 'stash' | 'favorites' | 'all';
const VIEWS: { value: MaterialView; label: string }[] = [{ value: 'stash', label: 'Stash' }, { value: 'favorites', label: 'Favorites' }, { value: 'all', label: 'All' }];

export const SEARCH_PLACEHOLDER = 'Brand, color or number';

export function inView(m: { quantity_in_stash: number | null; is_favorited: boolean }, view: MaterialView): boolean {
  return view === 'all' || (view === 'stash' ? m.quantity_in_stash != null : m.is_favorited);
}

export function ViewTabs({ value, onChange, style }: { value: MaterialView; onChange: (v: MaterialView) => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.tabs, style]}>
      {VIEWS.map((v) => (
        <TouchableOpacity
          key={v.value} style={[styles.tab, value === v.value && styles.active]} onPress={() => onChange(v.value)}
          accessibilityRole="button" accessibilityState={{ selected: value === v.value }}
        >
          <Text style={styles.text}>{v.label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const PAGE = 1000; // the most rows the backend sends at once

/** Every material this person has ever saved, newest first. */
export async function fetchAllMaterials<T>(userId: string, columns = '*'): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await supabase.from('materials').select(columns).eq('user_id', userId)
      .order('created_at', { ascending: false }).order('id').range(rows.length, rows.length + PAGE - 1);
    if (error) throw error;
    rows.push(...(data as T[]));
    if (data.length < PAGE) return rows;
  }
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: Space.md, marginLeft: -Space.xs },
  tab: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Space.xs, borderBottomWidth: 3, borderBottomColor: 'transparent' },
  active: { borderBottomColor: Colors.onLavender },
  text: { fontFamily: Fonts.titleMedium, fontSize: 17, color: Colors.onLavender },
});
