import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { Colors } from '../../constants/colors';
import { colorFromName, mixColors } from '../../lib/materialColors';
import { typeGroup } from '../../lib/materialUtils';

const SIZE = 28;
const PAPER = '#FFFDF9';
const NEEDLES: Record<string, string> = { bamboo: '#E3BE86', wood: '#B58A5E', metal: '#C9CED6', plastic: '#A9D0D3' };

type Paint = { fill: string; line: string; back: string; stitch: string; outline: ViewStyle };

/** Outline, strands and shadow all come from the one colour. An unknown colour is cream with a dashed outline. */
function paintFor(color: string | null): Paint {
  if (!color) return { fill: '#FBF4E6', line: '#D8CBBB', back: '#E6DACA', stitch: '#D8CBBB', outline: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#8D7E72' } };
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const light = 0.3 * r + 0.59 * g + 0.11 * b;
  return {
    fill: color,
    line: light < 75 ? mixColors(color, Colors.white, 0.32) : mixColors(color, Colors.text, 0.3),
    back: light < 75 ? mixColors(color, Colors.white, 0.25) : mixColors(color, Colors.text, 0.24),
    stitch: light > 200 ? mixColors(color, Colors.text, 0.25) : mixColors(color, Colors.white, 0.6),
    outline: { borderWidth: 1, borderColor: mixColors(color, Colors.text, 0.32) },
  };
}

/** A wound skein with a paper band. */
function Skein({ p }: { p: Paint }) {
  return (
    <View style={[styles.box, styles.skeinTilt]}>
      <View style={[styles.skein, { backgroundColor: p.fill }, p.outline]}>
        {[-23, -19, -15, 14, 18, 22].map((left) => <View key={left} style={[styles.strand, { left, borderColor: p.line }]} />)}
      </View>
      <View style={styles.band} />
    </View>
  );
}

/** Floss wound on a card. */
function Floss({ p }: { p: Paint }) {
  return (
    <>
      <View style={styles.card} />
      <View style={styles.cardHole} />
      <View style={[styles.floss, { backgroundColor: p.fill }, p.outline]}>
        {[2, 5, 8].map((top) => <View key={top} style={[styles.wrap, { top, backgroundColor: p.line }]} />)}
      </View>
    </>
  );
}

/** A square folded in two, with a line of stitches. */
function Fabric({ p }: { p: Paint }) {
  return (
    <>
      <View style={[styles.fabricBack, { backgroundColor: p.back }]} />
      <View style={[styles.fabric, { backgroundColor: p.fill }, p.outline]}><View style={[styles.stitches, { borderColor: p.stitch }]} /></View>
    </>
  );
}

function Needle({ color, hook }: { color: string; hook: boolean }) {
  const edge = mixColors(color, Colors.text, 0.35);
  const solid = mixColors(color, Colors.text, 0.2);
  return (
    <View style={[styles.box, styles.needleTilt]}>
      {hook ? (
        <>
          <View style={[styles.hookShaft, { backgroundColor: color, borderColor: edge }]} />
          <View style={[styles.hook, { borderColor: edge, borderLeftColor: 'transparent' }]} />
        </>
      ) : (
        <>
          <View style={[styles.shaft, { backgroundColor: solid }]} />
          <View style={[styles.tip, { borderTopColor: solid }]} />
          <View style={styles.knob} />
        </>
      )}
    </View>
  );
}

/** Anything else is a button. */
function ButtonShape({ p, color }: { p: Paint; color: string | null }) {
  const hole = color ? p.line : '#A6978A';
  return (
    <View style={[styles.button, { backgroundColor: p.fill }, p.outline]}>
      <View style={[styles.rim, { borderColor: p.line }]} />
      {[[8, 8], [12, 8], [8, 12], [12, 12]].map(([left, top]) => <View key={`${left}${top}`} style={[styles.hole, { left, top, backgroundColor: hole }]} />)}
    </View>
  );
}

type Swatchable = { material_type: string | null; color_name?: string | null; needle_type?: string | null; needle_material?: string | null };

/** A little drawing of the material in its own colour. The words beside it say the same, so screen readers skip it. */
export function MaterialSwatch({ material: m, color = colorFromName(m.color_name), style }: { material: Swatchable; color?: string | null; style?: StyleProp<ViewStyle> }) {
  const type = typeGroup(m.material_type);
  const p = paintFor(color);
  return (
    <View style={[styles.box, style]} pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="swatch">
      {type === 'yarn' ? <Skein p={p} />
        : type === 'thread/floss' ? <Floss p={p} />
        : type === 'fabric' ? <Fabric p={p} />
        : type === 'needle' ? <Needle color={NEEDLES[m.needle_material ?? ''] ?? NEEDLES.metal} hook={m.material_type === 'hook' || m.needle_type === 'crochet hook'} />
        : <ButtonShape p={p} color={color} />}
    </View>
  );
}

const at = (left: number, top: number, width: number, height: number): ViewStyle => ({ position: 'absolute', left, top, width, height });

const styles = StyleSheet.create({
  box: { width: SIZE, height: SIZE },
  skeinTilt: { transform: [{ rotate: '-24deg' }] },
  skein: { ...at(0, 5, 28, 18), borderRadius: 9, overflow: 'hidden' },
  strand: { ...at(0, -6, 28, 28), borderRadius: 14, borderWidth: 1 },
  band: { ...at(10, 4, 8, 20), borderRadius: 2, backgroundColor: PAPER, borderWidth: 1, borderColor: Colors.borderStrong },
  card: { ...at(3, 1, 22, 26), borderRadius: 5, backgroundColor: PAPER, borderWidth: 1, borderColor: Colors.borderStrong },
  cardHole: { ...at(12, 3, 4, 4), borderRadius: 2, borderWidth: 1, borderColor: Colors.borderStrong },
  floss: { ...at(1, 9, 26, 13), borderRadius: 3, overflow: 'hidden' },
  wrap: { ...at(0, 0, 26, 1), opacity: 0.75 },
  fabricBack: { ...at(6, 2, 20, 20), borderRadius: 4 },
  fabric: { ...at(2, 5, 21, 21), borderRadius: 4 },
  stitches: { ...at(2, 2, 15, 15), borderRadius: 2, borderWidth: 1, borderStyle: 'dashed' },
  needleTilt: { transform: [{ rotate: '40deg' }] },
  shaft: at(12.5, 6, 3, 15),
  tip: { ...at(12.5, 21, 0, 0), borderLeftWidth: 1.5, borderRightWidth: 1.5, borderTopWidth: 8, borderLeftColor: 'transparent', borderRightColor: 'transparent' },
  knob: { ...at(10, -1, 8, 8), borderRadius: 4, backgroundColor: Colors.primaryLight, borderWidth: 1, borderColor: '#8D78B5' },
  hookShaft: { ...at(12, 5, 4, 23), borderRadius: 2, borderWidth: 1 },
  hook: { ...at(11, -1, 8, 8), borderRadius: 4, borderWidth: 2.5, transform: [{ rotate: '-20deg' }] },
  button: { ...at(2, 2, 24, 24), borderRadius: 12 },
  rim: { ...at(2, 2, 18, 18), borderRadius: 9, borderWidth: 1, opacity: 0.6 },
  hole: { ...at(0, 0, 2.5, 2.5), borderRadius: 1.25 },
});
