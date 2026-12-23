import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../../constants/colors';
import { Fonts, GUTTER, Space, Typography } from '../../constants/typography';
import { getMaterialDetail, getMaterialDisplayName } from '../../lib/materialUtils';
import { formatAmount, isCounted, roundAmount } from '../../lib/stash';
import { Tag } from '../ui';

export type RowMaterial = {
  material_type: string | null; brand: string | null; name: string | null; color_name: string | null; color_code: string | null;
  fiber_content: string | null; yarn_weight: string | null; needle_type: string | null; needle_material: string | null;
  needle_size_mm: number | null; needle_size_us: string | null;
  quantity_in_stash: number | null; stash_unit: string | null; stash_status: string;
};

/** One material: name, colour and code, and how much is in the stash. `children` sit at the far right. */
export function MaterialRow({ material: m, onPress, onLongPress, selected, children }: {
  material: RowMaterial; onPress?: () => void; onLongPress?: () => void; selected?: boolean; children?: React.ReactNode;
}) {
  const name = getMaterialDisplayName(m);
  const detail = getMaterialDetail(m);
  const amount = isCounted(m) ? formatAmount(m.quantity_in_stash!, m.stash_unit) : '';
  const status = m.quantity_in_stash == null ? null : m.stash_status === 'used_up' ? 'Used up' : m.stash_status === 'reserved' ? 'Reserved' : null;
  const usedUp = status === 'Used up';
  return (
    <View style={[styles.row, selected && styles.selected]}>
      <TouchableOpacity
        style={styles.main} onPress={onPress} onLongPress={onLongPress} disabled={!onPress} activeOpacity={0.6}
        accessibilityRole={onPress ? 'button' : undefined} accessibilityState={{ selected: !!selected }}
        accessibilityLabel={[name, detail, amount, status].filter(Boolean).join(', ')}
      >
        <View style={styles.words}>
          <Text style={[styles.name, usedUp && styles.faded]} numberOfLines={2}>{name}</Text>
          {!!detail && <Text style={styles.detail} numberOfLines={2}>{detail}</Text>}
        </View>
        <View style={styles.stock}>
          {!!amount && !usedUp && (
            <Text style={styles.amount}>
              {roundAmount(m.quantity_in_stash!)}
              <Text style={styles.unit}>{amount.replace(/^[\d.]+/, '')}</Text>
            </Text>
          )}
          {status && <Tag label={status} tone={usedUp ? 'quiet' : 'brand'} style={styles.status} />}
        </View>
      </TouchableOpacity>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: Colors.border },
  selected: { backgroundColor: Colors.primaryUltraLight, marginHorizontal: -GUTTER, paddingHorizontal: GUTTER },
  main: { flex: 1, minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: Space.md, paddingVertical: Space.md },
  words: { flex: 1 },
  name: { ...Typography.cardTitle, fontSize: 17, lineHeight: 22 },
  faded: { color: Colors.textTertiary },
  detail: { ...Typography.cardSubtitle, fontSize: 15, lineHeight: 20 },
  stock: { alignItems: 'flex-end', gap: Space.xs, maxWidth: '50%' },
  amount: { fontFamily: Fonts.title, fontSize: 21, lineHeight: 26, color: Colors.primary, textAlign: 'right' },
  unit: { fontFamily: Fonts.bodyMedium, fontSize: 14, color: Colors.textSecondary },
  status: { alignSelf: 'flex-end' },
});
