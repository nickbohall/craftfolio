import React from 'react';
import {
  ActivityIndicator, Image, ImageSourcePropType, Modal, Platform, Pressable, ScrollView,
  StyleProp, StyleSheet, Text, TextInput, TextInputProps, TextStyle, TouchableOpacity, View, ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardSpace } from './KeyboardSpace';
import { Colors } from '../constants/colors';
import { Fonts, GUTTER, Radius, Space, Typography } from '../constants/typography';
import { useReducedMotion } from '../hooks/useReducedMotion';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
type Children = { children?: React.ReactNode };

// ---------------------------------------------------------------- headers

const SCALLOP = 26;

/** A row of half circles along the bottom of a lavender block, like a crocheted shell border. */
export function ScallopEdge({ color = Colors.primaryLight }: { color?: string }) {
  const [width, setWidth] = React.useState(0);
  const count = Math.max(1, Math.round(width / SCALLOP));
  const size = width / count;
  return (
    <View style={styles.scallops} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} pointerEvents="none">
      {width > 0 && Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ width: size, height: size, marginTop: -size / 2, borderRadius: size / 2, backgroundColor: color }} />
      ))}
    </View>
  );
}

/** Lavender header for the three tabs. */
export function TabHeader({ title, right, children }: { title: string; right?: React.ReactNode } & Children) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.tabHeaderWrap}>
      <View style={[styles.tabHeader, { paddingTop: Math.max(insets.top, 20) + 12 }]}>
        <View style={styles.tabHeaderRow}>
          <Text style={styles.tabHeaderTitle} accessibilityRole="header">{title}</Text>
          {right}
        </View>
        {children}
      </View>
      <ScallopEdge />
    </View>
  );
}

/** Cancel / title / action bar for forms and pushed screens. */
export function NavBar({ title, left, right }: { title?: string; left?: React.ReactNode; right?: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.navBar, { paddingTop: Math.max(insets.top, 12) + 6 }]}>
      <View style={styles.navSide}>{left}</View>
      <Text style={styles.navTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} accessibilityRole="header">{title}</Text>
      <View style={[styles.navSide, styles.navRight]}>{right}</View>
    </View>
  );
}

/** A text action inside NavBar. */
export function NavAction({ label, onPress, disabled, strong }: { label: string; onPress: () => void; disabled?: boolean; strong?: boolean }) {
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled} hitSlop={10} accessibilityRole="button" style={styles.navAction}>
      <Text style={[styles.navActionText, strong && styles.navActionStrong, disabled && styles.faded]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function BackButton({ onPress }: { onPress: () => void }) {
  return <IconButton icon="chevron-back" label="Back" onPress={onPress} />;
}

// ---------------------------------------------------------------- actions

type ButtonProps = {
  label: string; onPress: () => void; kind?: 'primary' | 'quiet' | 'outline' | 'danger' | 'link';
  icon?: IconName; loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
};

export function Button({ label, onPress, kind = 'primary', icon, loading, disabled, style }: ButtonProps) {
  const color = { primary: Colors.white, quiet: Colors.primary, outline: Colors.text, danger: Colors.error, link: Colors.primary }[kind];
  const off = disabled || loading;
  return (
    <TouchableOpacity
      style={[styles.button, styles[`button_${kind}`], off && styles.buttonOff, style]}
      onPress={onPress} disabled={off} activeOpacity={0.8}
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!off, busy: !!loading }}
    >
      {loading ? <ActivityIndicator color={color} /> : (
        <>
          {icon && <Ionicons name={icon} size={19} color={color} />}
          <Text style={[styles.buttonText, { color }]}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

/** Round icon-only button. `label` is what screen readers say. */
export function IconButton({ icon, label, onPress, filled, color = Colors.primary, size = 22, style }: {
  icon: IconName; label: string; onPress: () => void; filled?: boolean; color?: string; size?: number; style?: StyleProp<ViewStyle>;
}) {
  return (
    <TouchableOpacity onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={label} style={[styles.iconButton, filled && styles.iconButtonFilled, style]}>
      <Ionicons name={icon} size={size} color={color} />
    </TouchableOpacity>
  );
}

/** The floating + on the Journal and Stash tabs. */
export function AddButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.fab} onPress={onPress} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name="add" size={32} color={Colors.white} />
    </TouchableOpacity>
  );
}

// ---------------------------------------------------------------- choices and labels

/** A filter or option pill. With `menu`, it shows a chevron because it opens a sheet. */
export function Chip({ label, active, onPress, menu, onLavender }: { label: string; active?: boolean; onPress: () => void; menu?: boolean; onLavender?: boolean }) {
  const color = active ? Colors.white : onLavender ? Colors.onLavender : Colors.text;
  return (
    <TouchableOpacity
      hitSlop={4} style={[styles.chip, onLavender && styles.chipOnLavender, active && styles.chipActive]}
      onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!active }}
    >
      <Text style={[styles.chipText, { color }]} numberOfLines={1}>{label}</Text>
      {menu && <Ionicons name="chevron-down" size={14} color={color} />}
    </TouchableOpacity>
  );
}

const TONES = {
  success: { backgroundColor: Colors.successLight, color: Colors.success },
  warning: { backgroundColor: Colors.warningLight, color: Colors.warning },
  brand: { backgroundColor: Colors.primaryUltraLight, color: Colors.primary },
  quiet: { backgroundColor: Colors.surfaceElevated, color: Colors.textSecondary },
};
export type Tone = keyof typeof TONES;

/** A small status or type label. */
export function Tag({ label, tone = 'quiet', colors, style }: { label: string; tone?: Tone; colors?: { bg: string; text: string }; style?: StyleProp<ViewStyle> }) {
  const t = colors ? { backgroundColor: colors.bg, color: colors.text } : TONES[tone];
  return (
    <View style={[styles.tag, { backgroundColor: t.backgroundColor }, style]}>
      <Text style={[styles.tagText, { color: t.color }]}>{label}</Text>
    </View>
  );
}

export const STATUS: Record<string, { label: string; tone: Tone }> = {
  not_started: { label: 'Not started', tone: 'quiet' },
  in_progress: { label: 'In progress', tone: 'warning' },
  completed: { label: 'Finished', tone: 'success' },
  abandoned: { label: 'Paused', tone: 'quiet' },
};

/** The gift tag at journal-card size. The card's own label should say who it was for. */
export function GiftTagSmall({ name, style }: { name: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.smallTag, style]}>
      <View style={styles.smallHole} />
      <Text style={styles.smallName} numberOfLines={1}>For {name}</Text>
    </View>
  );
}

/** The signature: a paper gift tag on a string, saying who a project was made for. */
export function GiftTag({ name, note, style }: { name: string; note?: string | null; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.giftWrap, style]} accessible accessibilityLabel={`Made for ${name}${note ? `, ${note}` : ''}`}>
      <View style={styles.giftString} />
      <View style={styles.giftTag}>
        <View style={styles.giftHole} />
        <View style={styles.giftBody}>
          <Text style={styles.giftName} numberOfLines={2}>Made for {name}</Text>
          {!!note && <Text style={styles.giftNote}>{note}</Text>}
        </View>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- forms

/** Hidden from screen readers, because the field itself already says its name. */
const FieldLabel = ({ text }: { text: string }) => (
  <Text style={styles.fieldLabel} accessibilityElementsHidden importantForAccessibility="no">{text}</Text>
);

type FieldProps = TextInputProps & { label?: string; hint?: string; error?: string | null; right?: React.ReactNode; containerStyle?: StyleProp<ViewStyle> };

export const Field = React.forwardRef<TextInput, FieldProps>(function Field({ label, hint, error, right, containerStyle, style, autoFocus, ...input }, ref) {
  const [focused, setFocused] = React.useState(false);
  const box = React.useRef<TextInput>(null);
  React.useImperativeHandle(ref, () => box.current!);
  // Android ignores a keyboard request made before a sheet's window has opened, so there it is asked for a moment later.
  const focusLater = Platform.OS === 'android' && !!autoFocus;
  React.useEffect(() => {
    if (!focusLater) return;
    const timer = setTimeout(() => box.current?.focus(), 350);
    return () => clearTimeout(timer);
  }, [focusLater]);
  return (
    <View style={[styles.field, containerStyle]}>
      {!!label && <FieldLabel text={label} />}
      <View style={[styles.inputBox, focused && styles.inputFocused, !!error && styles.inputError]}>
        <TextInput
          ref={box} autoFocus={autoFocus && !focusLater} accessibilityLabel={label ?? input.placeholder} accessibilityHint={error || hint} placeholderTextColor={Colors.textTertiary} {...input}
          onFocus={(e) => { setFocused(true); input.onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); input.onBlur?.(e); }}
          style={[styles.input, input.multiline && styles.inputMultiline, style]}
        />
        {right}
      </View>
      {error ? <Text style={styles.fieldError} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text> : hint ? <Text style={styles.fieldHint}>{hint}</Text> : null}
    </View>
  );
});

/** Looks like a Field but opens a picker. */
export function PickerField({ label, value, placeholder, onPress, onClear, containerStyle }: {
  label?: string; value?: string | null; placeholder: string; onPress: () => void; onClear?: () => void; containerStyle?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.field, containerStyle]}>
      {!!label && <FieldLabel text={label} />}
      <View style={styles.inputBox}>
        <TouchableOpacity style={styles.pickerPress} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label ?? placeholder}: ${value || 'not set'}`}>
          <Text style={[styles.pickerText, !value && { color: Colors.textTertiary }]} numberOfLines={1}>{value || placeholder}</Text>
          {!(value && onClear) && <Ionicons name="chevron-down" size={18} color={Colors.textTertiary} />}
        </TouchableOpacity>
        {!!value && onClear && <IconButton icon="close-circle" size={20} color={Colors.textTertiary} label={`Clear ${label ?? ''}`.trim()} onPress={onClear} />}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- sheets

/** Bottom sheet. Tapping outside, or the system back gesture, closes it. */
export function Sheet({ visible, title, onClose, children, scroll = true }: { visible: boolean; title: string; onClose: () => void; scroll?: boolean } & Children) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  return (
    <Modal visible={visible} animationType={reduced ? 'fade' : 'slide'} transparent onRequestClose={onClose}>
      <KeyboardSpace style={styles.sheetWrap}>
        <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle} accessibilityRole="header">{title}</Text>
            <IconButton icon="close" label="Close" onPress={onClose} filled size={20} />
          </View>
          {scroll ? <ScrollView keyboardShouldPersistTaps="handled" style={styles.sheetScroll}>{children}</ScrollView> : children}
        </View>
      </KeyboardSpace>
    </Modal>
  );
}

/** One choice in a Sheet. */
export function OptionRow({ label, selected, onPress, left }: { label: string; selected?: boolean; onPress: () => void; left?: React.ReactNode }) {
  return (
    <TouchableOpacity style={[styles.option, selected && styles.optionSelected]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!selected }}>
      {left}
      <Text style={[styles.optionText, selected && styles.optionTextSelected]} numberOfLines={2}>{label}</Text>
      {selected && <Ionicons name="checkmark" size={20} color={Colors.primary} />}
    </TouchableOpacity>
  );
}

// ---------------------------------------------------------------- empty states

export function EmptyState({ image, title, text, action, onAction }: { image?: ImageSourcePropType; title: string; text?: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.empty}>
      {image && <Image source={image} style={styles.emptyImage} resizeMode="contain" />}
      <Text style={styles.emptyTitle}>{title}</Text>
      {!!text && <Text style={styles.emptyText}>{text}</Text>}
      {!!action && onAction && <Button label={action} onPress={onAction} style={styles.emptyAction} />}
    </View>
  );
}

const center: ViewStyle = { alignItems: 'center', justifyContent: 'center' };
const centeredText: TextStyle = { textAlign: 'center' };

const styles = StyleSheet.create({
  scallops: { flexDirection: 'row', height: SCALLOP / 2 + 1, overflow: 'hidden' },
  tabHeaderWrap: { zIndex: 1 },
  tabHeader: { backgroundColor: Colors.primaryLight, paddingHorizontal: GUTTER, paddingBottom: Space.sm },
  tabHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Space.md, minHeight: 44 },
  tabHeaderTitle: { ...Typography.screenTitle, color: Colors.onLavender, flexShrink: 1 },

  navBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: GUTTER - 6, paddingBottom: Space.sm, backgroundColor: Colors.background },
  navSide: { minWidth: 76, minHeight: 44, flexDirection: 'row', alignItems: 'center' },
  navRight: { justifyContent: 'flex-end' },
  navTitle: { ...Typography.navTitle, flex: 1, textAlign: 'center', marginHorizontal: Space.sm },
  navAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 },
  navActionText: { fontFamily: Fonts.bodyMedium, fontSize: 16, color: Colors.textSecondary },
  navActionStrong: { fontFamily: Fonts.bodyBold, color: Colors.primary },
  faded: { opacity: 0.4 },

  button: { ...center, flexDirection: 'row', gap: Space.sm, minHeight: 52, paddingHorizontal: 24, borderRadius: Radius.pill },
  button_primary: { backgroundColor: Colors.primary },
  button_quiet: { backgroundColor: Colors.primaryUltraLight },
  button_outline: { backgroundColor: Colors.surface, borderWidth: 1.5, borderColor: Colors.border },
  button_danger: { backgroundColor: 'transparent' },
  button_link: { backgroundColor: 'transparent', minHeight: 44 },
  buttonOff: { opacity: 0.5 },
  buttonText: { ...Typography.button, textAlign: 'center' },
  iconButton: { ...center, width: 40, height: 40, borderRadius: 20 },
  iconButtonFilled: { backgroundColor: Colors.primaryUltraLight },
  fab: {
    ...center, position: 'absolute', right: GUTTER, bottom: GUTTER, width: 60, height: 60, borderRadius: 30, backgroundColor: Colors.primary,
    shadowColor: Colors.onLavender, shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 6,
  },

  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 38, paddingHorizontal: 14, borderRadius: Radius.pill, backgroundColor: Colors.surface, borderWidth: 1.5, borderColor: Colors.border, maxWidth: 200 },
  chipOnLavender: { backgroundColor: '#FFFFFF80', borderColor: 'transparent' },
  chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { fontFamily: Fonts.bodyMedium, fontSize: 14, flexShrink: 1 },
  tag: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.sm },
  tagText: { fontFamily: Fonts.bodyBold, fontSize: 13, lineHeight: 17 },

  giftWrap: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%', transform: [{ rotate: '-2deg' }] },
  giftString: { width: 34, height: 2, marginLeft: -GUTTER, marginRight: -14, zIndex: 1, borderRadius: 1, backgroundColor: Colors.warning, transform: [{ rotate: '14deg' }] },
  giftTag: {
    flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 12, paddingLeft: 12, paddingRight: 20, paddingVertical: 12, backgroundColor: Colors.primaryLight,
    borderTopLeftRadius: 24, borderBottomLeftRadius: 24, borderTopRightRadius: 8, borderBottomRightRadius: 8,
  },
  giftHole: { width: 14, height: 14, borderRadius: 7, backgroundColor: Colors.background, borderWidth: 2, borderColor: Colors.primary },
  giftBody: { flexShrink: 1 },
  giftName: { fontFamily: Fonts.title, fontSize: 19, lineHeight: 24, color: Colors.onLavender },
  giftNote: { fontFamily: Fonts.bodyMedium, fontSize: 14, lineHeight: 19, color: Colors.onLavender },

  smallTag: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%', minHeight: 26, gap: 6, paddingLeft: 7, paddingRight: 10, paddingVertical: 2,
    backgroundColor: Colors.primaryLight, borderTopLeftRadius: 13, borderBottomLeftRadius: 13, borderTopRightRadius: 5, borderBottomRightRadius: 5,
  },
  smallHole: { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.background },
  smallName: { fontFamily: Fonts.title, fontSize: 14, lineHeight: 19, color: Colors.onLavender, flexShrink: 1 },

  field: { marginBottom: Space.lg },
  fieldLabel: { ...Typography.label, marginBottom: 6 },
  inputBox: { flexDirection: 'row', alignItems: 'center', minHeight: 50, borderRadius: Radius.md, borderWidth: 1.5, borderColor: Colors.borderStrong, backgroundColor: Colors.surface },
  inputFocused: { borderColor: Colors.primary },
  inputError: { borderColor: Colors.error },
  input: { flex: 1, minWidth: 0, fontFamily: Fonts.body, fontSize: 16, color: Colors.text, paddingHorizontal: 14, paddingVertical: 12 },
  inputMultiline: { minHeight: 104, textAlignVertical: 'top', lineHeight: 22 },
  fieldHint: { ...Typography.small, marginTop: 5 },
  fieldError: { ...Typography.small, color: Colors.error, marginTop: 5 },
  pickerPress: { flex: 1, minHeight: 47, flexDirection: 'row', alignItems: 'center', gap: Space.sm, paddingHorizontal: 14 },
  pickerText: { flex: 1, fontFamily: Fonts.body, fontSize: 16, color: Colors.text },

  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: '#33251F66' },
  sheet: { maxHeight: '82%', backgroundColor: Colors.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: GUTTER, paddingTop: Space.lg },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Space.md, marginBottom: Space.md },
  sheetTitle: { ...Typography.sectionTitle, fontSize: 22, lineHeight: 28, flex: 1 },
  sheetScroll: { flexGrow: 0 },
  option: { flexDirection: 'row', alignItems: 'center', gap: Space.md, minHeight: 50, paddingHorizontal: 14, paddingVertical: 10, borderRadius: Radius.md },
  optionSelected: { backgroundColor: Colors.primaryUltraLight },
  optionText: { ...Typography.body, flex: 1 },
  optionTextSelected: { fontFamily: Fonts.bodyBold, color: Colors.primary },

  empty: { flex: 1, ...center, paddingHorizontal: 36, paddingVertical: 32 },
  emptyImage: { width: 168, height: 168, marginBottom: Space.md },
  emptyTitle: { ...Typography.sectionTitle, fontSize: 23, lineHeight: 29, ...centeredText },
  emptyText: { ...Typography.body, color: Colors.textSecondary, ...centeredText, marginTop: 6, maxWidth: 320 },
  emptyAction: { marginTop: Space.xl },
});
