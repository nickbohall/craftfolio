import React, { useEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, type StyleProp, type ViewStyle } from 'react-native';

/** Keeps its content above the keyboard. */
export function KeyboardSpace({ style, children }: { style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  // On Android, KeyboardAvoidingView leaves a blank strip as tall as the system bars after the keyboard closes,
  // so there it only works while the keyboard is open.
  const [open, setOpen] = useState(() => Platform.OS !== 'android' || Keyboard.isVisible());
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const listeners = [
      Keyboard.addListener('keyboardDidShow', () => setOpen(true)),
      Keyboard.addListener('keyboardDidHide', () => setOpen(false)),
    ];
    return () => listeners.forEach((l) => l.remove());
  }, []);
  return <KeyboardAvoidingView style={style} behavior="padding" enabled={open}>{children}</KeyboardAvoidingView>;
}
