import React from 'react';
import { Image, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, ScallopEdge } from '../../components/ui';
import { Colors } from '../../constants/colors';
import { GUTTER, Radius, Space, Typography } from '../../constants/typography';

const mascot = require('../../../assets/images/mascot-happy.png');

const POINTS = [
  { icon: 'images', title: 'What you made', text: 'Photos of every project, even the ones you gave away.' },
  { icon: 'gift', title: 'Who it was for', text: 'So you never knit the same person two hats by accident.' },
  { icon: 'basket', title: 'What you used', text: 'The yarn, the color, the needle size, for next time.' },
] as const;

export default function WelcomeScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const size = height < 640 ? 96 : 156;
  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={[styles.hero, { paddingTop: Math.max(insets.top, 20) + Space.md }]}>
          <Image source={mascot} style={{ width: size, height: size }} resizeMode="contain" />
          <Text style={styles.title} accessibilityRole="header">Welcome to Craftfolio</Text>
          <Text style={styles.subtitle}>A place to remember the things you make by hand.</Text>
        </View>
        <ScallopEdge />
        <View style={styles.points}>
          {POINTS.map((p) => (
            <View key={p.title} style={styles.point}>
              <View style={styles.icon}><Ionicons name={p.icon} size={22} color={Colors.primary} /></View>
              <View style={styles.pointText}>
                <Text style={styles.pointTitle}>{p.title}</Text>
                <Text style={styles.pointDetail}>{p.text}</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + Space.md }]}>
        <Button label="Get started" onPress={() => navigation.navigate('OnboardingSetName')} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  scroll: { paddingBottom: Space.md },
  hero: { alignItems: 'center', backgroundColor: Colors.primaryLight, paddingHorizontal: GUTTER, paddingBottom: Space.lg },
  title: { ...Typography.pageTitle, color: Colors.onLavender, textAlign: 'center', marginTop: Space.sm },
  subtitle: { ...Typography.body, color: Colors.onLavender, textAlign: 'center', marginTop: Space.xs, maxWidth: 300 },
  points: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: GUTTER + 4, paddingTop: Space.xl, gap: Space.xl },
  point: { flexDirection: 'row', gap: 14 },
  icon: { width: 44, height: 44, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryUltraLight },
  pointText: { flex: 1 },
  pointTitle: { ...Typography.cardTitle, fontSize: 18, lineHeight: 23 },
  pointDetail: { ...Typography.body, color: Colors.textSecondary },
  bottom: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: GUTTER, paddingTop: Space.md },
});
