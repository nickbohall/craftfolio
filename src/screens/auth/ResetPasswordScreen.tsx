import React, { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { Button, Field } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { abandonReset, authMessage, requestPasswordCode, setNewPassword, verifyPasswordCode } from '../../lib/supabase';
import { validateNewPassword } from '../../lib/validation';
import { AuthLayout, Notice } from './AuthLayout';
import { PasswordField } from './PasswordField';

/** The emailed code plus a new password. */
export default function ResetPasswordScreen({ navigation, route }: any) {
  const email: string = route.params.email;
  const { finishRecovery } = useAuth();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [resent, setResent] = useState(false);
  const [loading, setLoading] = useState(false);
  // A code works once, so after it is accepted only the password can still need another try.
  const [verified, setVerified] = useState(false);
  const abandoned = useRef(false);
  useUnsavedChanges(false, loading); // no going back while the code or password is on its way
  // The password whose save got no reply: it may have been saved.
  const unsure = useRef<string | null>(null);

  // Leaving after the code was accepted, without a new password, must not leave them half signed in.
  useEffect(() => () => { if (abandoned.current) abandonReset(); }, []);

  async function handleSave() {
    if (loading) return;
    setResent(false);
    const invalid = (!verified && code.length < 6 ? 'Type the 6-digit code from the email.' : null) ?? validateNewPassword(password);
    setError(invalid ?? '');
    if (invalid) return;
    setLoading(true);
    try {
      if (!verified) {
        await verifyPasswordCode(email, code);
        abandoned.current = true;
        setVerified(true);
      }
      await setNewPassword(password).catch((e) => {
        if (e?.code === 'same_password' && unsure.current === password) return;
        unsure.current = e?.code ? null : password;
        throw e;
      });
    } catch (e) {
      setError(authMessage(e));
      setLoading(false);
      return;
    }
    abandoned.current = false;
    Alert.alert('Password changed', 'You’re signed in with your new password.');
    await finishRecovery();
  }

  async function handleResend() {
    setError('');
    setResent(false);
    try {
      await requestPasswordCode(email);
      setCode('');
      setResent(true);
    } catch (e) {
      setError(authMessage(e));
    }
  }

  return (
    <AuthLayout
      title={verified ? 'Choose a new password' : 'Check your email'}
      text={verified ? `This is for ${email}. Pick one you don’t use anywhere else.` : `If ${email} has an account, a 6-digit code is on its way.`}
      onBack={() => navigation.goBack()}
    >
      <Notice text={error} />
      {resent && <Notice good text="Sent. Use the code in the newest email." />}
      {!verified && (
        <Field
          label="Code" placeholder="6-digit code" value={code} onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 10))}
          keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code"
        />
      )}
      <PasswordField isNew label="New password" value={password} onChangeText={setPassword} returnKeyType="go" onSubmitEditing={handleSave} />
      <Button label="Save new password" onPress={handleSave} loading={loading} />
      {!verified && <Button label="Send a new code" kind="link" onPress={handleResend} disabled={loading} />}
    </AuthLayout>
  );
}
