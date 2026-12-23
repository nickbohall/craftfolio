import React, { useState } from 'react';
import { Button } from '../../components/ui';
import { authMessage, requestPasswordCode } from '../../lib/supabase';
import { validatePasswordReset } from '../../lib/validation';
import { AuthLayout, Notice } from './AuthLayout';
import { EmailField } from './EmailField';

export default function ForgotPasswordScreen({ navigation, route }: any) {
  const [email, setEmail] = useState<string>(route.params?.email ?? '');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSend() {
    if (loading) return;
    const invalid = validatePasswordReset(email);
    setError(invalid ?? '');
    if (invalid) return;
    setLoading(true);
    try {
      await requestPasswordCode(email);
      navigation.navigate('ResetPassword', { email: email.trim() });
    } catch (e) {
      setError(authMessage(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout title="Reset your password" text="We’ll email you a 6-digit code to type in here." onBack={() => navigation.goBack()}>
      <Notice text={error} />
      <EmailField value={email} onChangeText={setEmail} returnKeyType="send" onSubmitEditing={handleSend} />
      <Button label="Email me a code" onPress={handleSend} loading={loading} />
    </AuthLayout>
  );
}
