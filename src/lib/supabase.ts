import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import * as AuthSession from 'expo-auth-session';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { File as ExpoFile } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import type { Database } from '../types/database';
import { logOutPurchases } from './revenuecat';
import { generateSlug } from './slugUtils';
import { cleanName } from './validation';

WebBrowser.maybeCompleteAuthSession();

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

// supabase-js's own default name, spelled out so we can tell "signed out" from "can't refresh right now".
const SESSION_KEY = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;

const ExpoSecureStoreAdapter = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
};

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: ExpoSecureStoreAdapter,
    storageKey: SESSION_KEY,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

/** Whether this phone holds a session, even one that can't be refreshed right now. */
export async function hasStoredSession(): Promise<boolean> {
  return !!(await SecureStore.getItemAsync(SESSION_KEY).catch(() => null));
}

/** A plain sentence for anything the sign-in service can answer. */
export function authMessage(e: any): string {
  switch (e?.code) {
    case 'invalid_credentials': return 'That email and password don’t match. Try again, or reset your password.';
    case 'email_not_confirmed': return 'Your email isn’t confirmed yet. Open the link we sent you, then sign in.';
    case 'email_address_invalid':
    case 'validation_failed': return 'Please enter a valid email address.';
    case 'weak_password': return 'That password is too easy to guess. Try a longer one.';
    case 'same_password': return 'That’s already your password. Choose a different one.';
    case 'otp_expired': return 'That code is wrong or has expired. Check the newest email, or send a new code.';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit': return 'Too many tries. Wait a minute, then try again.';
  }
  if (e?.status === 429) return 'Too many tries. Wait a minute, then try again.';
  if (e?.name === 'AuthRetryableFetchError') return 'Couldn’t connect. Check your connection and try again.';
  return 'Something went wrong. Please try again.';
}

/**
 * Creates the account. No session comes back while the address still has to be confirmed, and the
 * same happens for an address that already has an account, so callers can't tell the two apart.
 */
export async function signUpWithEmail(email: string, password: string, displayName: string) {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    // A database trigger creates the users row from this (see 00007_fix_signup.sql).
    options: { data: { display_name: cleanName(displayName) } },
  });
  if (error?.code === 'user_already_exists' || error?.code === 'email_exists') return { user: null, session: null };
  if (error) throw error;
  return data;
}

export async function resendConfirmation(email: string) {
  const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim() });
  if (error) throw error;
}

let leaving: Promise<unknown> = Promise.resolve();
/** Ends a password reset that was given up on. Signing in waits for it, or it would sign them straight out again. */
export function abandonReset() { leaving = signOut().catch(() => {}); }

export async function signInWithEmail(email: string, password: string) {
  await leaving;
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  return data;
}

export async function signInWithGoogle(): Promise<void> {
  await leaving;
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

    if (!accessToken || !refreshToken) throw new Error('Google sign-in returned no session.');
    const { error: sessionError } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (sessionError) throw sessionError;
  }
}

export async function signInWithApple(): Promise<void> {
  await leaving;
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
  const appleDisplayName = cleanName(
    [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' '),
  );

  const { data: existing } = await supabase
    .from('users')
    .select('id, display_name')
    .eq('id', data.user.id)
    .maybeSingle();

  if (!existing) {
    const displayName = appleDisplayName || 'Crafter';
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
}

/** Emails a 6-digit code. Succeeds whether or not the address has an account. */
export async function requestPasswordCode(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
  if (error) throw error;
}

/** Trades the emailed code for a session. The code works once. */
// Accepting the code signs this phone in before there is a new password. If the app closes in between, the next
// start signs out again (see AuthProvider), so a reset is never a way in without choosing one.
const UNFINISHED_RESET = 'craftfolio-unfinished-reset';
export const isResetUnfinished = async () => !!(await SecureStore.getItemAsync(UNFINISHED_RESET).catch(() => null));
export const clearUnfinishedReset = () => SecureStore.deleteItemAsync(UNFINISHED_RESET).catch(() => {});

/** At startup: signs out of a reset that never got its new password, even with no connection. */
export async function endUnfinishedReset() {
  await Promise.race([supabase.auth.signOut({ scope: 'local' }).catch(() => {}), new Promise((resolve) => setTimeout(resolve, 8_000))]);
  // Without a connection signOut keeps the stored session, so remove it here.
  await SecureStore.deleteItemAsync(SESSION_KEY).catch(() => {});
  if (!(await hasStoredSession())) await clearUnfinishedReset();
}

export async function verifyPasswordCode(email: string, code: string) {
  await SecureStore.setItemAsync(UNFINISHED_RESET, '1').catch(() => {});
  const { error } = await supabase.auth.verifyOtp({ type: 'recovery', email: email.trim(), token: code });
  if (error) {
    await clearUnfinishedReset();
    throw error;
  }
}

export async function setNewPassword(password: string) {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
}

/**
 * Signs this phone out: first of the account, then of the store. If the account sign-out fails, the
 * store keeps its user too, so a purchase can never land on a nobody.
 */
export async function signOut() {
  let { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) {
    // The server couldn't be told. With the stored session gone, signing out needs no network.
    await SecureStore.deleteItemAsync(SESSION_KEY);
    ({ error } = await supabase.auth.signOut({ scope: 'local' }));
  }
  if (error) throw error;
  await logOutPurchases();
}

/** True only when the server says the signed-in account no longer exists. */
export async function accountIsGone(): Promise<boolean> {
  const { error } = await supabase.auth.getUser();
  return error?.code === 'user_not_found';
}

const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MB

const MAX_PHOTO_SIDE = 2000;

/**
 * Always re-encode: library photos can be HEIC (most browsers can't show it) and carry the
 * location they were taken at, and these files are public.
 */
export const trace = (m: string) => { fetch(`${supabaseUrl}/test/trace?${encodeURIComponent(m)}`).catch(() => {}); };
async function reencode(uri: string): Promise<string> {
  trace('reencode start ' + uri.slice(-40));
  const options = { compress: 0.85, format: SaveFormat.JPEG };
  const full = await manipulateAsync(uri, [], options); trace(`reencoded ${full.width}x${full.height}`);
  if (Math.max(full.width, full.height) <= MAX_PHOTO_SIDE) return full.uri;
  const resize = full.width >= full.height ? { width: MAX_PHOTO_SIDE } : { height: MAX_PHOTO_SIDE };
  return (await manipulateAsync(uri, [{ resize }], options)).uri;
}

// One at a time: a decoded photo takes 100 MB or more, and several at once can get the app killed.
let encoding: Promise<unknown> = Promise.resolve();
function toUploadableJpeg(uri: string): Promise<string> {
  const mine = encoding.then(() => reencode(uri));
  encoding = mine.catch(() => {});
  return mine;
}

/** `name` makes trying again safe: the same photo keeps its address instead of being stored twice. */
export async function uploadProjectPhoto(localUri: string, userId: string, name: string = Crypto.randomUUID()): Promise<string> {
  const file = new ExpoFile(await toUploadableJpeg(localUri));
  trace('reading file'); const arrayBuffer = await file.arrayBuffer(); trace('read ' + arrayBuffer.byteLength);

  if (arrayBuffer.byteLength > MAX_PHOTO_BYTES) {
    throw new Error('Photo exceeds 10 MB limit. Please choose a smaller image.');
  }

  const filename = `${userId}/${name}.jpg`;

  const { error } = await supabase.storage
    .from('project-photos')
    .upload(filename, arrayBuffer, { contentType: 'image/jpeg' });

  // An earlier try got through and only its reply was lost.
  const stored = error && ((error as any).statusCode === '409' || /already exists|duplicate/i.test(error.message));
  if (error && !stored) throw error;

  const { data } = supabase.storage
    .from('project-photos')
    .getPublicUrl(filename);

  return data.publicUrl;
}
