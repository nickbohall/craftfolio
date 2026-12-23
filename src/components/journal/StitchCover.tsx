import React, { memo } from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { Colors } from '../../constants/colors';

// Stands in for a photo: a flat swatch of the craft's own stitch, drawn with plain Views.

const LAVENDER = Colors.primaryLight;
const PALE = '#DED2F0';
const MIST = Colors.primaryUltraLight;
const CREAM = '#FFFBF4';
const DEEP = '#9C84C8';

type Size = { width: number; height: number };

/** Runs `draw` for every cell of a grid that covers the area, centred so both edges are cut alike. */
function grid({ width, height }: Size, w: number, h: number, draw: (col: number, row: number, left: number, top: number) => React.ReactNode) {
  const cols = Math.ceil(width / w / 2) * 2 + 1;
  const rows = Math.ceil(height / h) + 1;
  const x0 = (width - cols * w) / 2;
  const y0 = (height - rows * h) / 2;
  return Array.from({ length: rows * cols }, (_, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return <React.Fragment key={i}>{draw(col, row, x0 + col * w, y0 + row * h)}</React.Fragment>;
  });
}

const at = (left: number, top: number, width: number, height: number, backgroundColor: string, more?: ViewStyle): ViewStyle =>
  ({ position: 'absolute', left, top, width, height, backgroundColor, ...more });

/** Stockinette, with a cream colourwork band every so often. */
function Knit(size: Size) {
  const W = 26, H = 19;
  return grid(size, W, H, (col, row, x, y) => {
    const band = row % 8;
    const color = band === 2 || band === 6 ? CREAM : band === 4 ? (col % 2 ? CREAM : DEEP) : band === 3 || band === 5 ? (col % 2 ? DEEP : CREAM) : PALE;
    const leg = { borderRadius: 5 };
    return (
      <>
        <View style={at(x + 2.5, y, 9.5, 20, color, { ...leg, transform: [{ rotate: '-28deg' }] })} />
        <View style={at(x + 14, y, 9.5, 20, color, { ...leg, transform: [{ rotate: '28deg' }] })} />
      </>
    );
  });
}

/** Granny squares joined in cream. */
function Crochet(size: Size) {
  const S = 62;
  return grid(size, S, S, (col, row, x, y) => {
    const [outer, middle, heart] = (col + row) % 2 ? [LAVENDER, CREAM, DEEP] : [DEEP, PALE, CREAM];
    const petal = (dx: number, dy: number) => <View style={at(x + S / 2 - 6 + dx, y + S / 2 - 6 + dy, 12, 12, heart, { borderRadius: 6 })} />;
    return (
      <>
        <View style={at(x + 3, y + 3, S - 6, S - 6, outer, { borderRadius: 11 })} />
        <View style={at(x + 11, y + 11, S - 22, S - 22, middle, { borderRadius: 9 })} />
        <View style={at(x + 17, y + 17, S - 34, S - 34, outer, { borderRadius: 8 })} />
        {petal(-5, 0)}{petal(5, 0)}{petal(0, -5)}{petal(0, 5)}
      </>
    );
  });
}

const HEART = ['.x.x.', 'xxxxx', 'xxxxx', '.xxx.', '..x..'];

/** Counted hearts on cream cloth. */
function CrossStitch(size: Size) {
  const S = 11, TILE = 8;
  return grid(size, S * TILE, S * TILE, (col, row, x, y) => {
    const color = (col + row) % 2 ? DEEP : LAVENDER;
    const stitch = (cx: number, cy: number, c: string) => ['45deg', '-45deg'].map((rotate) => (
      <View key={`${cx},${cy},${rotate}`} style={at(x + cx * S - 1, y + cy * S + S / 2 - 1.75, S + 2, 3.5, c, { borderRadius: 2, transform: [{ rotate }] })} />
    ));
    return (
      <>
        {HEART.map((line, cy) => [...line].map((c, cx) => (c === 'x' ? stitch(cx + 1.5, cy + 1.5, color) : null)))}
        {stitch(-0.5, -0.5, DEEP)}
      </>
    );
  });
}

/** Lazy-daisy flowers. */
function Embroidery(size: Size) {
  const S = 74;
  return grid(size, S, S * 0.86, (col, row, x, y) => {
    const cx = x + S / 2 + (row % 2 ? S / 2 : 0);
    const cy = y + S * 0.43;
    const color = (col + row) % 2 ? LAVENDER : DEEP;
    return (
      <>
        {[0, 60, 120].map((deg) => (
          <View key={deg} style={at(cx - 6, cy - 25, 12, 50, color, { borderRadius: 6, transform: [{ rotate: `${deg}deg` }] })} />
        ))}
        <View style={at(cx - 7, cy - 7, 14, 14, CREAM, { borderRadius: 7 })} />
        <View style={at(cx - 3, cy - 3, 6, 6, '#E5B98F', { borderRadius: 3 })} />
      </>
    );
  });
}

/** Over-and-under weave. */
function Woven(size: Size) {
  const S = 30;
  return grid(size, S, S, (col, row, x, y) => {
    const across = (col + row) % 2 === 0;
    return across
      ? <View style={at(x - 4, y + 3, S + 8, S - 6, CREAM, { borderRadius: 8 })} />
      : <View style={at(x + 3, y - 4, S - 6, S + 8, col % 4 < 2 ? LAVENDER : DEEP, { borderRadius: 8 })} />;
  });
}

/** Rows of crocheted shells, like the edge under the headers. */
function Shells({ width, height }: Size) {
  const count = Math.max(3, Math.round(width / 46));
  const S = width / count;
  const rows = Math.ceil(height / (S / 2)) + 1;
  const colors = [LAVENDER, MIST, PALE, CREAM];
  // From the bottom up, so each row overlaps the one below it.
  return Array.from({ length: rows }, (_, i) => rows - 1 - i).map((row) => (
    Array.from({ length: count + 1 }, (_, col) => (
      <View
        key={`${row},${col}`}
        style={at((col - (row % 2 ? 0.5 : 0)) * S, row * (S / 2) - S / 2, S, S, colors[row % 4], { borderRadius: S / 2 })}
      />
    ))
  ));
}

const PATTERNS: [RegExp, (size: Size) => React.ReactNode, string][] = [
  [/knit/i, Knit, LAVENDER],
  [/crochet|tatting|lace/i, Crochet, CREAM],
  [/cross|needlepoint|latch|rug|bead|mosaic/i, CrossStitch, CREAM],
  [/embroider/i, Embroidery, MIST],
  [/quilt|sew|weav|fabric|macram|basket/i, Woven, PALE],
];

/** Decorative: hidden from screen readers. */
export const StitchCover = memo(function StitchCover({ craft, width, height }: Size & { craft?: string | null }) {
  const [, draw, ground] = PATTERNS.find(([name]) => name.test(craft ?? '')) ?? [null, Shells, PALE];
  return (
    <View
      style={[styles.cover, { width, height, backgroundColor: ground }]} pointerEvents="none"
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="stitch-cover"
    >
      {draw({ width, height })}
    </View>
  );
});

const styles = StyleSheet.create({ cover: { overflow: 'hidden' } });
