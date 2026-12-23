import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import * as AuthSession from 'expo-auth-session';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { File as ExpoFile } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import type { Database } from '../types/database';
import { logInPurchases, logOutPurchases } from './revenuecat';

WebBrowser.maybeCompleteAuthSession();

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

const ExpoSecureStoreAdapter = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
};

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

import { generateSlug } from './slugUtils';

export async function signUpWithEmail(email: string, password: string, displayName: string) {
  const { data: authData, error: authError } = await supabase.auth.signUp({
    email,
    password,
    // A database trigger creates the users row from this (see 00007_fix_signup.sql).
    options: { data: { display_name: displayName.trim() } },
  });

  if (authError) throw authError;
  if (!authData.user) throw new Error('Sign up succeeded but no user returned');

  // No session yet means the address still has to be confirmed.
  if (authData.session) {
    await logInPurchases(authData.user.id).catch((e) => {
      if (__DEV__) console.warn('[auth] logInPurchases after signUp failed:', e?.message ?? e);
    });
  }

  return authData;
}

export async function signInWithEmail(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) throw error;

  if (data.user) {
    await logInPurchases(data.user.id).catch((e) => {
      if (__DEV__) console.warn('[auth] logInPurchases after signIn failed:', e?.message ?? e);
    });
  }

  return data;
}

export async function signInWithGoogle(): Promise<void> {
  const redirectUrl = AuthSession.makeRedirectUri({
    scheme: 'craftfolio',
    path: 'auth/callback',
  });

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: redirectUrl,
      skipBrowserRedirect: true,
    },
  });

  if (error) throw error;

  const result = await WebBrowser.openAuthSessionAsync(
    data.url,
    redirectUrl
  );

  if (result.type === 'success') {
    const { url } = result;

    // Supabase returns tokens in hash fragment, not query params
    const hashParams = new URLSearchParams(url.split('#')[1]);
    const accessToken = hashParams.get('access_token');
    const refreshToken = hashParams.get('refresh_token');

    if (accessToken && refreshToken) {
      const { data: sessionData, error: sessionError } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (sessionError) throw sessionError;

      if (sessionData.user) {
        await logInPurchases(sessionData.user.id).catch((e) => {
          if (__DEV__) console.warn('[auth] logInPurchases after Google signIn failed:', e?.message ?? e);
        });
      }
    }
  }
}

export async function signInWithApple(): Promise<void> {
  const rawNonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    rawNonce
  );

  const credential = await AppleAuthentication.signInAsync({
    requestedScopes: [
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
      AppleAuthentication.AppleAuthenticationScope.EMAIL,
    ],
    nonce: hashedNonce,
  });

  if (!credential.identityToken) {
    throw new Error('Apple Sign-In did not return an identity token.');
  }

  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.identityToken,
    nonce: rawNonce,
  });

  if (error) throw error;
  if (!data.user) throw new Error('Apple Sign-In succeeded but no user returned.');

  // Apple only returns fullName/email on the FIRST sign-in. Persist immediately.
  const appleDisplayName = [credential.fullName?.givenName, credential.fullName?.familyName]
    .filter(Boolean)
    .join(' ')
    .trim();

  const { data: existing } = await supabase
    .from('users')
    .select('id, display_name')
    .eq('id', data.user.id)
    .maybeSingle();

  if (!existing) {
    const displayName = appleDisplayName || data.user.email?.split('@')[0] || 'Crafter';
    const { error: insertError } = await supabase.from('users').insert({
      id: data.user.id,
      email: data.user.email ?? credential.email ?? '',
      display_name: displayName,
      portfolio_slug: generateSlug(displayName),
    });
    if (insertError && __DEV__) {
      console.warn('[auth] users insert after Apple signIn failed:', insertError.message);
    }
  } else if (!existing.display_name && appleDisplayName) {
    await supabase
      .from('users')
      .update({ display_name: appleDisplayName, portfolio_slug: generateSlug(appleDisplayName) })
      .eq('id', data.user.id);
  }

  await logInPurchases(data.user.id).catch((e) => {
    if (__DEV__) console.warn('[auth] logInPurchases after Apple signIn failed:', e?.message ?? e);
  });
}

export async function resetPassword(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email);
  if (error) throw error;
}

export async function signOut() {
  await logOutPurchases().catch((e) => {
    if (__DEV__) console.warn('[auth] logOutPurchases during signOut failed:', e?.message ?? e);
  });
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MB

const MAX_PHOTO_SIDE = 2000;

/**
 * Always re-encode: library photos can be HEIC (most browsers can't show it) and carry the
 * location they were taken at, and these files are public.
 */
async function toUploadableJpeg(uri: string): Promise<string> {
  const options = { compress: 0.85, format: SaveFormat.JPEG };
  const full = await manipulateAsync(uri, [], options);
  if (Math.max(full.width, full.height) <= MAX_PHOTO_SIDE) return full.uri;
  const resize = full.width >= full.height ? { width: MAX_PHOTO_SIDE } : { height: MAX_PHOTO_SIDE };
  return (await manipulateAsync(uri, [{ resize }], options)).uri;
}

export async function uploadProjectPhoto(localUri: string, userId: string): Promise<string> {
  const file = new ExpoFile(await toUploadableJpeg(localUri));
  const arrayBuffer = await file.arrayBuffer();

  if (arrayBuffer.byteLength > MAX_PHOTO_BYTES) {
    throw new Error('Photo exceeds 10 MB limit. Please choose a smaller image.');
  }

  const filename = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`;

  const { error } = await supabase.storage
    .from('project-photos')
    .upload(filename, arrayBuffer, { contentType: 'image/jpeg' });

  if (error) throw error;

  const { data } = supabase.storage
    .from('project-photos')
    .getPublicUrl(filename);

  return data.publicUrl;
}
