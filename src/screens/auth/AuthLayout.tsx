import React from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, Button, NavBar, ScallopEdge } from '../../components/ui';
import { Colors } from '../../constants/colors';
import { GUTTER, Radius, Space, Typography } from '../../constants/typography';

const mascot = require('../../../assets/images/mascot-neutral.png');

/** Scrolling form page. With `hero`, it opens on the mascot; otherwise it has a plain title. */
export function AuthLayout({ hero, title, text, onBack, children }: {
  hero?: boolean; title: string; text?: string; onBack?: () => void; children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const mascotSize = height < 640 ? 76 : 112;
  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {!hero && <NavBar left={onBack && <BackButton onPress={onBack} />} />}
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + Space.xl }}>
        {hero && (
          <>
            <View style={[styles.hero, { paddingTop: Math.max(insets.top, 20) + Space.sm }]}>
              <Image source={mascot} style={{ width: mascotSize, height: mascotSize }} resizeMode="contain" />
              <Text style={styles.heroTitle} accessibilityRole="header">{title}</Text>
              {!!text && <Text style={styles.heroText}>{text}</Text>}
            </View>
            <ScallopEdge />
          </>
        )}
        <View style={styles.form}>
          {!hero && <Text style={styles.title} accessibilityRole="header">{title}</Text>}
          {!hero && !!text && <Text style={styles.text}>{text}</Text>}
          {children}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** What went wrong, or what just happened, with an optional next step. */
export function Notice({ text, good, action, onAction }: { text: string; good?: boolean; action?: string; onAction?: () => void }) {
  if (!text) return null;
  return (
    <View style={[styles.notice, good && styles.noticeGood]} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Text style={[styles.noticeText, good && { color: Colors.success }]}>{text}</Text>
      {!!action && onAction && <Button label={action} kind="link" onPress={onAction} style={styles.noticeAction} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  hero: { alignItems: 'center', backgroundColor: Colors.primaryLight, paddingHorizontal: GUTTER, paddingBottom: Space.md },
  heroTitle: { ...Typography.screenTitle, color: Colors.onLavender, textAlign: 'center', marginTop: Space.xs },
  heroText: { ...Typography.body, color: Colors.onLavender, textAlign: 'center' },
  form: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: GUTTER, paddingTop: Space.xl },
  title: { ...Typography.pageTitle },
  text: { ...Typography.body, color: Colors.textSecondary, marginTop: 6, marginBottom: Space.xl },
  notice: { backgroundColor: Colors.errorLight, borderRadius: Radius.md, paddingHorizontal: 14, paddingVertical: Space.md, marginBottom: Space.lg },
  noticeGood: { backgroundColor: Colors.successLight },
  noticeText: { ...Typography.body, fontSize: 15, lineHeight: 21, color: Colors.error },
  noticeAction: { alignSelf: 'flex-start', paddingHorizontal: 0 },
});
