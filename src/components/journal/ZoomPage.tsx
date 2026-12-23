import React, { useEffect, useRef } from 'react';
import { Animated, PanResponder, Platform, ScrollView, View, type GestureResponderEvent } from 'react-native';

const MAX = 4;
const DOUBLE_TAP = 2.5;

type Props = { width: number; height: number; active: boolean; onZoom: (zoomed: boolean) => void; children: React.ReactNode };

/** One page of the photo viewer: pinch or double-tap to look closer, then drag around. */
export function ZoomPage(props: Props) {
  if (Platform.OS === 'android') return <AndroidZoom {...props} />;
  // iPhones zoom a scroll view by themselves. Android ignores these settings.
  const { width, height, children } = props;
  return (
    <ScrollView
      style={{ width, height }} contentContainerStyle={{ width, height }} maximumZoomScale={MAX} minimumZoomScale={1} bouncesZoom centerContent
      showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  );
}

const spread = (e: GestureResponderEvent) => {
  const [a, b] = e.nativeEvent.touches;
  return Math.max(1, Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY));
};
const middle = (e: GestureResponderEvent) => {
  const t = e.nativeEvent.touches;
  return { x: t.reduce((sum, p) => sum + p.pageX, 0) / t.length, y: t.reduce((sum, p) => sum + p.pageY, 0) / t.length };
};

function AndroidZoom({ width, height, active, onZoom, children }: Props) {
  const scale = useRef(new Animated.Value(1)).current;
  const x = useRef(new Animated.Value(0)).current;
  const y = useRef(new Animated.Value(0)).current;
  const now = useRef({ scale: 1, x: 0, y: 0 });
  const size = useRef({ width, height });
  size.current = { width, height };
  const report = useRef(onZoom);
  report.current = onZoom;

  /** Moves the photo, never past its edges. */
  const show = (s: number, dx: number, dy: number) => {
    const zoom = Math.max(1, Math.min(MAX, s));
    // While zoomed, the list must not take a quick drag for a swipe to the next photo.
    if (zoom > 1.01 !== now.current.scale > 1.01) report.current(zoom > 1.01);
    const [mx, my] = [(size.current.width * (zoom - 1)) / 2, (size.current.height * (zoom - 1)) / 2];
    now.current = { scale: zoom, x: Math.max(-mx, Math.min(mx, dx)), y: Math.max(-my, Math.min(my, dy)) };
    scale.setValue(zoom); x.setValue(now.current.x); y.setValue(now.current.y);
  };
  // Swiping to another photo, or turning the phone, starts again from the whole photo.
  useEffect(() => { show(1, 0, 0); }, [active, width, height]);

  const responder = useRef((() => {
    let fingers = 0;
    let from = { spread: 1, at: { x: 0, y: 0 }, scale: 1, x: 0, y: 0 };
    const begin = (e: GestureResponderEvent) => {
      fingers = e.nativeEvent.touches.length;
      from = { spread: fingers > 1 ? spread(e) : 1, at: middle(e), ...now.current };
    };
    // One finger still swipes between photos until this one is zoomed in.
    const wants = (e: GestureResponderEvent) => e.nativeEvent.touches.length > 1 || now.current.scale > 1.01;
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: (e) => e.nativeEvent.touches.length > 1,
      onMoveShouldSetPanResponderCapture: (e, g) => wants(e) && (e.nativeEvent.touches.length > 1 || Math.hypot(g.dx, g.dy) > 4),
      onPanResponderGrant: begin,
      onPanResponderMove: (e) => {
        if (e.nativeEvent.touches.length !== fingers) return begin(e); // a finger came or went
        const at = middle(e);
        const s = fingers > 1 ? Math.max(1, Math.min(MAX, (from.scale * spread(e)) / from.spread)) : from.scale;
        // Keep the spot under the fingers where it is.
        const [cx, cy] = [from.at.x - size.current.width / 2, from.at.y - size.current.height / 2];
        const k = s / from.scale;
        show(s, cx - (cx - from.x) * k + at.x - from.at.x, cy - (cy - from.y) * k + at.y - from.at.y);
      },
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
    });
  })()).current;

  const lastTap = useRef({ time: 0, x: 0, y: 0 });
  const start = useRef({ x: 0, y: 0, moved: false });
  /** Double taps are watched from the side, so they never get in the way of a swipe. */
  const taps = {
    onTouchStart: (e: GestureResponderEvent) => {
      start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, moved: e.nativeEvent.touches.length > 1 };
    },
    onTouchEnd: (e: GestureResponderEvent) => {
      const { pageX, pageY } = e.nativeEvent;
      if (start.current.moved || Math.hypot(pageX - start.current.x, pageY - start.current.y) > 12) return;
      const time = Date.now();
      const twice = time - lastTap.current.time < 300 && Math.hypot(pageX - lastTap.current.x, pageY - lastTap.current.y) < 40;
      lastTap.current = { time: twice ? 0 : time, x: pageX, y: pageY };
      if (!twice) return;
      if (now.current.scale > 1.01) show(1, 0, 0);
      else show(DOUBLE_TAP, (width / 2 - pageX) * (DOUBLE_TAP - 1), (height / 2 - pageY) * (DOUBLE_TAP - 1));
    },
  };

  return (
    <View style={{ width, height, overflow: 'hidden' }} {...responder.panHandlers} {...taps}>
      <Animated.View style={{ width, height, transform: [{ translateX: x }, { translateY: y }, { scale }] }}>{children}</Animated.View>
    </View>
  );
}
