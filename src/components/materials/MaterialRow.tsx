import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Colors } from '../../constants/colors';
import { Fonts, GUTTER, Space, Typography } from '../../constants/typography';
import { getMaterialDetail, getMaterialDisplayName } from '../../lib/materialUtils';
import { formatAmount, isCounted, roundAmount } from '../../lib/stash';
import { Tag } from '../ui';
import { MaterialSwatch } from './MaterialSwatch';

export type RowMaterial = {
  material_type: string | null; brand: string | null; name: string | null; color_name: string | null; color_code: string | null;
  fiber_content: string | null; yarn_weight: string | null; needle_type: string | null; needle_material: string | null;
  needle_size_mm: number | null; needle_size_us: string | null; collection?: string | null; dye_lot?: string | null; notes?: string | null;
  quantity_in_stash: number | null; stash_unit: string | null; stash_status: string;
};

/** One material: a swatch, name, colour and code, and how much is in the stash. `children` sit at the far right. */
export function MaterialRow({ material: m, onPress, onLongPress, selected, children }: {
  material: RowMaterial; onPress?: () => void; onLongPress?: () => void; selected?: boolean; children?: React.ReactNode;
}) {
  const { fontScale } = useWindowDimensions();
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
        <MaterialSwatch material={m} style={usedUp && styles.usedUp} />
        <View style={styles.body}>
          <View style={[styles.words, { flexBasis: 110 * fontScale }]}>
            <Text style={[styles.name, usedUp && styles.faded]} numberOfLines={2}>{name}</Text>
            {!!detail && <Text style={styles.detail} numberOfLines={2}>{detail}</Text>}
            {status === 'Reserved' && <Tag label={status} tone="brand" style={styles.reserved} />}
          </View>
          {usedUp ? <Tag label={status} style={styles.stock} /> : !!amount && (
            <Text style={[styles.stock, styles.amount]} numberOfLines={1}>
              {roundAmount(m.quantity_in_stash!)}
              <Text style={styles.unit}>{amount.replace(/^[\d.]+/, '')}</Text>
            </Text>
          )}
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
  usedUp: { opacity: 0.5 },
  // The amount moves under the name when there isn't room beside it.
  body: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: Space.md, rowGap: Space.xs },
  words: { flexGrow: 1, flexShrink: 1 },
  name: { ...Typography.cardTitle, fontSize: 17, lineHeight: 22 },
  faded: { color: Colors.textTertiary },
  detail: { ...Typography.cardSubtitle, fontSize: 15, lineHeight: 20 },
  stock: { marginLeft: 'auto', alignSelf: 'center' },
  amount: { fontFamily: Fonts.title, fontSize: 21, lineHeight: 26, color: Colors.primary, textAlign: 'right' },
  unit: { fontFamily: Fonts.bodyMedium, fontSize: 14, color: Colors.textSecondary },
  reserved: { marginTop: 6 },
});
