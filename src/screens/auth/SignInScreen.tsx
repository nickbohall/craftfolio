import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { Button } from '../../components/ui';
import { Space } from '../../constants/typography';
import { authMessage, resendConfirmation, signInWithEmail } from '../../lib/supabase';
import { validateSignIn } from '../../lib/validation';
import { AuthLayout, Notice } from './AuthLayout';
import { EmailField } from './EmailField';
import { PasswordField } from './PasswordField';
import { SocialButtons } from './SocialButtons';

export default function SignInScreen({ navigation, route }: any) {
  const [email, setEmail] = useState<string>(route.params?.email ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  // Coming back from sign-up brings the address along.
  useEffect(() => { if (route.params?.email) setEmail(route.params.email); }, [route.params?.email]);

  function show(message: string) {
    setError(message);
    setUnconfirmed(false);
    setSent(false);
  }

  async function handleSignIn() {
    if (loading) return;
    const invalid = validateSignIn(email, password);
    show(invalid?.form ?? '');
    if (invalid) return;
    setLoading(true);
    try {
      await signInWithEmail(email, password);
    } catch (e: any) {
      show(authMessage(e));
      setUnconfirmed(e?.code === 'email_not_confirmed');
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    try {
      await resendConfirmation(email);
      show('');
      setSent(true);
    } catch (e) {
      setError(authMessage(e));
    }
  }

  return (
    <AuthLayout hero title="Craftfolio" text="Your handmade portfolio.">
      <Notice text={error} action={unconfirmed ? 'Send the email again' : undefined} onAction={handleResend} />
      {sent && <Notice good text="Sent. Open the link in the email, then sign in." />}
      <EmailField value={email} onChangeText={setEmail} />
      <PasswordField value={password} onChangeText={setPassword} returnKeyType="go" onSubmitEditing={handleSignIn} />
      <Button label="Forgot password?" kind="link" onPress={() => navigation.navigate('ForgotPassword', { email: email.trim() })} style={styles.forgot} />
      <Button label="Sign in" onPress={handleSignIn} loading={loading} />
      <SocialButtons onError={show} />
      <Button label="New here? Create an account" kind="link" onPress={() => navigation.navigate('SignUp')} style={styles.other} />
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  forgot: { alignSelf: 'flex-end', marginTop: -Space.md, marginBottom: Space.xs, paddingHorizontal: 4 },
  other: { marginTop: Space.md },
});
