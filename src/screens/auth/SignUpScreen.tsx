import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { Button, Field } from '../../components/ui';
import { Space } from '../../constants/typography';
import { authMessage, resendConfirmation, signUpWithEmail } from '../../lib/supabase';
import { MAX_NAME_LENGTH, validateSignUp } from '../../lib/validation';
import { AuthLayout, Notice } from './AuthLayout';
import { EmailField } from './EmailField';
import { PasswordField } from './PasswordField';
import { SocialButtons } from './SocialButtons';

export default function SignUpScreen({ navigation }: any) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState('');
  const [resent, setResent] = useState(false);

  async function handleSignUp() {
    if (loading) return;
    const invalid = validateSignUp(email, password, name);
    setError(invalid ? invalid.form ?? invalid.email ?? invalid.password ?? 'Please check what you typed.' : '');
    if (invalid) return;
    setLoading(true);
    try {
      const { session } = await signUpWithEmail(email, password, name);
      if (!session) setSentTo(email.trim());
    } catch (e) {
      setError(authMessage(e));
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    setError('');
    setResent(false);
    setLoading(true);
    try {
      await resendConfirmation(sentTo);
      setResent(true);
    } catch (e) {
      setError(authMessage(e));
    } finally {
      setLoading(false);
    }
  }

  if (sentTo) {
    return (
      <AuthLayout
        title="Check your email" onBack={() => { setSentTo(''); setError(''); setResent(false); }}
        text={`If ${sentTo} is new to Craftfolio, a confirmation link is on its way. Open it, then come back and sign in.\n\nIf you already have an account, sign in or reset your password.`}
      >
        <Notice text={error} />
        {resent && <Notice good text="Sent again. It can take a minute, and may land in spam." />}
        <Button label="Go to sign in" onPress={() => navigation.popTo('SignIn', { email: sentTo })} />
        <Button label="Send the email again" kind="link" onPress={handleResend} disabled={loading} style={styles.other} />
        <Button label="Reset my password" kind="link" onPress={() => navigation.navigate('ForgotPassword', { email: sentTo })} />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Create your account" text="Free to start. No subscription, ever." onBack={() => navigation.goBack()}>
      <Notice text={error} />
      <Field
        label="Name" placeholder="What people call you" value={name} onChangeText={setName} maxLength={MAX_NAME_LENGTH}
        textContentType="name" autoComplete="name" autoCapitalize="words"
      />
      <EmailField value={email} onChangeText={setEmail} />
      <PasswordField isNew value={password} onChangeText={setPassword} returnKeyType="go" onSubmitEditing={handleSignUp} />
      <Button label="Create account" onPress={handleSignUp} loading={loading} />
      <SocialButtons signUp onError={setError} />
      <Button label="Already have an account? Sign in" kind="link" onPress={() => navigation.goBack()} style={styles.other} />
    </AuthLayout>
  );
}

const styles = StyleSheet.create({ other: { marginTop: Space.md } });
