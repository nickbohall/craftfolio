import React, { useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Colors } from '../../constants/colors';
import { Space, Typography } from '../../constants/typography';
import { signInWithApple, signInWithGoogle } from '../../lib/supabase';

const HEIGHT = 50;

/** Apple's own button, and Google at the same size. */
export function SocialButtons({ signUp, onError }: { signUp?: boolean; onError: (message: string) => void }) {
  const [busy, setBusy] = useState<'Apple' | 'Google' | null>(null);

  async function run(name: 'Apple' | 'Google', signIn: () => Promise<void>) {
    if (busy) return;
    onError('');
    setBusy(name);
    try {
      await signIn();
    } catch (e: any) {
      if (e?.code !== 'ERR_REQUEST_CANCELED') onError(`Couldn’t sign in with ${name}. Check your connection and try again.`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <View>
      <View style={styles.divider}>
        <View style={styles.line} />
        <Text style={styles.or}>or</Text>
        <View style={styles.line} />
      </View>
      {Platform.OS === 'ios' && (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={signUp ? AppleAuthentication.AppleAuthenticationButtonType.SIGN_UP : AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={HEIGHT / 2}
          style={styles.apple}
          onPress={() => run('Apple', signInWithApple)}
        />
      )}
      <TouchableOpacity
        style={styles.google} onPress={() => run('Google', signInWithGoogle)} disabled={!!busy} activeOpacity={0.8}
        accessibilityRole="button" accessibilityLabel={signUp ? 'Sign up with Google' : 'Sign in with Google'}
      >
        {busy === 'Google' ? <ActivityIndicator color={Colors.text} /> : (
          <>
            <Ionicons name="logo-google" size={18} color="#4285F4" />
            <Text style={styles.googleText}>{signUp ? 'Sign up with Google' : 'Sign in with Google'}</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  divider: { flexDirection: 'row', alignItems: 'center', gap: Space.md, marginVertical: Space.lg },
  line: { flex: 1, height: 1, backgroundColor: Colors.border },
  or: { ...Typography.label },
  apple: { height: HEIGHT, alignSelf: 'stretch', marginBottom: Space.md },
  google: {
    height: HEIGHT, borderRadius: HEIGHT / 2, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Space.sm,
    backgroundColor: Colors.white, borderWidth: 1.5, borderColor: Colors.text,
  },
  googleText: { ...Typography.button, color: Colors.text },
});
