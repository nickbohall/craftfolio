import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Button, Field, IconButton, TabHeader, Tag } from '../../components/ui';
import { Colors } from '../../constants/colors';
import { Fonts, GUTTER, Radius, Space, Typography } from '../../constants/typography';
import { useAuth } from '../../hooks/useAuth';
import { usePremium } from '../../hooks/usePremium';
import { APP_VERSION } from '../../lib/analytics';
import { FALLBACK_PRICE } from '../../lib/plan';
import { getPremiumPrice } from '../../lib/revenuecat';
import { sharePortfolio } from '../../lib/sharing';
import { accountIsGone, signOut, supabase } from '../../lib/supabase';
import { MAX_NAME_LENGTH, cleanName } from '../../lib/validation';

const SUPPORT = 'support@getcraftfolio.com';
const PRIVACY_URL = 'https://getcraftfolio.com/privacy';

export default function ProfileScreen() {
  const { user } = useAuth();
  const { isPremium, loading: premiumLoading, devToggle } = usePremium();
  const navigation = useNavigation<any>();
  const [profile, setProfile] = useState<{ display_name: string | null; portfolio_slug: string | null } | null>(null);
  const [draftName, setDraftName] = useState<string | null>(null); // null when not editing
  const [nameError, setNameError] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [price, setPrice] = useState(FALLBACK_PRICE);
  const [busy, setBusy] = useState<'signOut' | 'delete' | null>(null);
  const [devUnlocked, setDevUnlocked] = useState(false);
  const versionTaps = useRef<number[]>([]);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      supabase.from('users').select('portfolio_slug, display_name').eq('id', user.id).maybeSingle()
        .then(({ data }) => { if (data) setProfile(data); });
    }, [user])
  );

  // The store can only answer once the Pro check has connected to it.
  useEffect(() => {
    if (!premiumLoading && !isPremium) getPremiumPrice().then((p) => { if (p) setPrice(p); });
  }, [premiumLoading, isPremium]);

  const savedName = cleanName(profile?.display_name ?? '');

  function stopEditing() {
    setDraftName(null);
    setNameError('');
  }

  async function handleSaveName() {
    if (!user || draftName === null || savingName) return;
    const name = cleanName(draftName);
    if (!name) {
      setNameError('Type a name first. A nickname is fine.');
      return;
    }
    if (name === profile?.display_name) return stopEditing();
    setNameError('');
    setSavingName(true);
    // The portfolio address stays the same, so links people already shared keep working.
    const { data, error } = await supabase.from('users').update({ display_name: name })
      .eq('id', user.id).select('portfolio_slug, display_name').maybeSingle();
    setSavingName(false);
    if (error || !data) {
      setNameError('Couldn’t save your name. Check your connection and try again.');
      return;
    }
    setProfile(data);
    stopEditing();
  }

  async function handleShare() {
    if (!user || sharing) return;
    setSharing(true);
    await sharePortfolio(user.id, profile?.portfolio_slug ?? null).finally(() => setSharing(false));
  }

  async function handleSignOut() {
    if (busy) return;
    setBusy('signOut');
    try {
      await signOut();
    } catch {
      Alert.alert('Couldn’t sign out', 'You’re still signed in. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function deleteAccount() {
    setBusy('delete');
    try {
      const { data, error } = await supabase.functions.invoke('delete-account');
      // The reply can get lost after the account is already gone, so ask before calling it a failure.
      const deleted = (!error && data?.success) || (await accountIsGone());
      if (!deleted) {
        Alert.alert('Your account wasn’t deleted', `Check your connection and try again. If it keeps happening, email ${SUPPORT} and we’ll delete it for you.`);
        return;
      }
      await signOut();
      Alert.alert('Account deleted', 'Your account, projects and photos are gone. Thank you for making things with us.');
    } catch {
      Alert.alert('Something went wrong', `Please try again, or email ${SUPPORT}.`);
    } finally {
      setBusy(null);
    }
  }

  function confirmDelete() {
    if (busy) return;
    Alert.alert(
      'Delete your account?',
      'This permanently deletes your projects, photos and materials. It can’t be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete my account', style: 'destructive', onPress: deleteAccount },
      ],
    );
  }

  const openLink = (url: string, fallback: string) => Linking.openURL(url).catch(() => Alert.alert('Couldn’t open that', fallback));

  // Seven quick taps on the version show the Pro switch in development builds.
  function handleVersionTap() {
    const now = Date.now();
    versionTaps.current = [...versionTaps.current.filter((t) => now - t < 3000), now];
    if (versionTaps.current.length < 7) return;
    versionTaps.current = [];
    setDevUnlocked((on) => !on);
  }

  return (
    <View style={styles.container}>
      <TabHeader title="Profile" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <View style={styles.person}>
          {/* Small phones need the whole row for typing. */}
          {draftName === null && <Image source={require('../../../assets/images/mascot-icon.png')} style={styles.mascot} resizeMode="contain" />}
          <View style={styles.personText}>
            {draftName === null ? (
              <TouchableOpacity
                style={styles.nameRow} disabled={!profile} onPress={() => setDraftName(savedName)}
                accessibilityRole="button" accessibilityLabel={savedName ? `${savedName}, edit name` : 'Add your name'}
              >
                <Text style={styles.name} numberOfLines={2}>{savedName || (profile ? 'Add your name' : ' ')}</Text>
                {!!profile && <Ionicons name="pencil" size={17} color={Colors.primary} />}
              </TouchableOpacity>
            ) : (
              <Field
                placeholder="Display name" value={draftName} onChangeText={setDraftName} error={nameError} maxLength={MAX_NAME_LENGTH}
                autoFocus autoCapitalize="words" returnKeyType="done" onSubmitEditing={handleSaveName} editable={!savingName}
                containerStyle={styles.nameField}
                right={savingName ? <ActivityIndicator color={Colors.primary} style={styles.nameBusy} /> : (
                  <>
                    <IconButton icon="close" label="Cancel" color={Colors.textTertiary} onPress={stopEditing} style={styles.nameAction} />
                    <IconButton icon="checkmark" label="Save name" onPress={handleSaveName} style={styles.nameAction} />
                  </>
                )}
              />
            )}
            {!!user?.email && <Text style={styles.email} numberOfLines={1}>{user.email}</Text>}
            {isPremium && <Tag label="Pro" tone="brand" style={styles.proTag} />}
          </View>
        </View>

        <Button label="Share my portfolio" icon="share-outline" onPress={handleShare} loading={sharing} />
        <Text style={styles.shareHint}>One page with every project you’ve made public.</Text>

        {!isPremium && !premiumLoading && (
          <TouchableOpacity style={styles.pro} onPress={() => navigation.navigate('Upgrade')} activeOpacity={0.8} accessibilityRole="button">
            <View style={styles.proText}>
              <Text style={styles.proTitle}>Get Craftfolio Pro</Text>
              <Text style={styles.proDetail}>Unlimited projects and label scanning. {price} once, no subscription.</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={Colors.onLavender} />
          </TouchableOpacity>
        )}

        <View style={styles.rows}>
          <Row label="Get help" onPress={() => openLink(`mailto:${SUPPORT}`, `Email us at ${SUPPORT}.`)} />
          <Row label="Privacy policy" onPress={() => openLink(PRIVACY_URL, 'Visit getcraftfolio.com/privacy.')} />
          {__DEV__ && devUnlocked && <Row label={`Toggle Pro (dev): ${isPremium ? 'on' : 'off'}`} onPress={devToggle} />}
          <Row label="Sign out" onPress={handleSignOut} busy={busy === 'signOut'} />
          <Row label="Delete account" onPress={confirmDelete} busy={busy === 'delete'} danger last />
        </View>

        <Text style={styles.version} onPress={__DEV__ ? handleVersionTap : undefined}>Craftfolio {APP_VERSION}</Text>
      </ScrollView>
    </View>
  );
}

function Row({ label, onPress, busy, danger, last }: { label: string; onPress: () => void; busy?: boolean; danger?: boolean; last?: boolean }) {
  return (
    <TouchableOpacity
      style={[styles.row, last && styles.rowLast]} onPress={onPress} disabled={busy}
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy: !!busy }}
    >
      <Text style={[styles.rowText, danger && { color: Colors.error }]}>{label}</Text>
      {busy && <ActivityIndicator color={danger ? Colors.error : Colors.primary} />}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: GUTTER, paddingTop: Space.lg, paddingBottom: Space.xxl },
  person: { flexDirection: 'row', alignItems: 'center', gap: Space.lg, marginBottom: Space.xl },
  mascot: { width: 76, height: 76 },
  personText: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, minHeight: 44 },
  name: { ...Typography.pageTitle, fontSize: 24, lineHeight: 30, flexShrink: 1 },
  nameField: { marginBottom: Space.xs },
  nameAction: { width: 44, height: 44 },
  nameBusy: { marginHorizontal: 14 },
  email: { ...Typography.cardSubtitle },
  proTag: { marginTop: Space.sm },
  shareHint: { ...Typography.small, textAlign: 'center', marginTop: Space.sm },
  pro: { flexDirection: 'row', alignItems: 'center', gap: Space.md, marginTop: Space.xl, padding: Space.lg, borderRadius: Radius.lg, backgroundColor: Colors.primaryLight },
  proText: { flex: 1 },
  proTitle: { fontFamily: Fonts.title, fontSize: 19, lineHeight: 24, color: Colors.onLavender },
  proDetail: { fontFamily: Fonts.bodyMedium, fontSize: 15, lineHeight: 21, color: Colors.onLavender, marginTop: 2 },
  rows: { marginTop: Space.xl },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 50, borderBottomWidth: 1, borderBottomColor: Colors.border },
  rowLast: { borderBottomWidth: 0 },
  rowText: { ...Typography.body },
  version: { ...Typography.small, color: Colors.textTertiary, textAlign: 'center', marginTop: Space.lg, paddingVertical: Space.md },
});
