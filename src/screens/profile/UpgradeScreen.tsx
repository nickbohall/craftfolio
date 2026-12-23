import React, { useEffect, useState } from 'react';
import { Alert, Image, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../../constants/colors';
import { GUTTER, Radius, Space, Typography } from '../../constants/typography';
import { Button, IconButton, ScallopEdge } from '../../components/ui';
import { usePremium } from '../../hooks/usePremium';
import { track } from '../../lib/analytics';
import { FALLBACK_PRICE, FREE_PROJECT_LIMIT } from '../../lib/plan';
import { getPremiumPrice } from '../../lib/revenuecat';

const mascotHappy = require('../../../assets/images/mascot-happy.png');
const TERMS_URL = 'https://getcraftfolio.com/terms';
const PRIVACY_URL = 'https://getcraftfolio.com/privacy';

const BENEFITS = [
  { icon: 'images', title: 'Every project you make', text: `Free keeps ${FREE_PROJECT_LIMIT}. Pro keeps them all.` },
  { icon: 'scan', title: 'Label scanning', text: 'Photograph a yarn band or floss label and the details fill themselves in.' },
] as const;

export default function UpgradeScreen({ navigation }: any) {
  const { isPremium, loading, purchase, restore } = usePremium();
  const [price, setPrice] = useState(FALLBACK_PRICE);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    track('upgrade_viewed');
    getPremiumPrice().then((p) => { if (p) setPrice(p); });
  }, []);

  const handlePurchase = async () => {
    try {
      await purchase();
    } catch (e: any) {
      Alert.alert('Purchase failed', e?.message ?? 'Please try again.');
    }
  };

  const openLink = (url: string) => Linking.openURL(url).catch(() => {});

  return (
    <View style={styles.container}>
      <View style={[styles.hero, { paddingTop: Math.max(insets.top, 12) + 6 }]}>
        <IconButton icon="close" label="Close" onPress={() => navigation.goBack()} color={Colors.onLavender} size={26} style={styles.close} />
        <Image source={mascotHappy} style={styles.mascot} resizeMode="contain" />
        <Text style={styles.title} accessibilityRole="header">
          {isPremium ? 'You have Craftfolio Pro' : 'Keep everything you make'}
        </Text>
        <Text style={styles.subtitle}>
          {isPremium ? 'Thank you for supporting a small app.' : 'Pay once. It’s yours for good, with no subscription.'}
        </Text>
      </View>
      <ScallopEdge />

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Space.xl }]}>
        {BENEFITS.map((b) => (
          <View key={b.title} style={styles.benefit}>
            <View style={styles.benefitIcon}><Ionicons name={b.icon} size={22} color={Colors.primary} /></View>
            <View style={styles.benefitText}>
              <Text style={styles.benefitTitle}>{b.title}</Text>
              <Text style={styles.benefitDetail}>{b.text}</Text>
            </View>
          </View>
        ))}

        {isPremium ? (
          <Button label="Done" onPress={() => navigation.goBack()} style={styles.buy} />
        ) : (
          <>
            <Button label={`Get Pro for ${price}`} onPress={handlePurchase} loading={loading} style={styles.buy} />
            <Button label="Restore purchase" kind="link" onPress={restore} disabled={loading} />
            <Text style={styles.legal}>
              One-time purchase, charged to your store account. See the{' '}
              <Text style={styles.legalLink} onPress={() => openLink(TERMS_URL)}>terms</Text> and{' '}
              <Text style={styles.legalLink} onPress={() => openLink(PRIVACY_URL)}>privacy policy</Text>.
            </Text>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  hero: { backgroundColor: Colors.primaryLight, alignItems: 'center', paddingHorizontal: GUTTER, paddingBottom: Space.lg },
  close: { alignSelf: 'flex-start', marginLeft: -8 },
  mascot: { width: 128, height: 128, marginTop: -Space.sm },
  title: { ...Typography.pageTitle, color: Colors.onLavender, textAlign: 'center', marginTop: Space.sm },
  subtitle: { ...Typography.body, color: Colors.onLavender, textAlign: 'center', marginTop: Space.xs, maxWidth: 300 },
  content: { paddingHorizontal: GUTTER + 4, paddingTop: Space.xl },
  benefit: { flexDirection: 'row', gap: 14, marginBottom: Space.xl },
  benefitIcon: { width: 44, height: 44, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryUltraLight },
  benefitText: { flex: 1 },
  benefitTitle: { ...Typography.cardTitle, fontSize: 18, lineHeight: 23 },
  benefitDetail: { ...Typography.body, color: Colors.textSecondary },
  buy: { marginTop: Space.md },
  legal: { ...Typography.small, textAlign: 'center', marginTop: Space.sm },
  legalLink: { color: Colors.primary, textDecorationLine: 'underline' },
});
