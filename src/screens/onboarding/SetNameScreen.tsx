import React, { useEffect, useRef, useState } from 'react';
import { Button, Field } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';
import { MAX_NAME_LENGTH, cleanName } from '../../lib/validation';
import { AuthLayout } from '../auth/AuthLayout';

export default function SetNameScreen({ navigation }: any) {
  const { user, completeOnboarding } = useAuth();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const typed = useRef(false);

  useEffect(() => {
    if (!user) return;
    supabase.from('users').select('display_name').eq('id', user.id).maybeSingle().then(({ data }) => {
      // Never replace what someone has started typing.
      if (!typed.current && data?.display_name) setName(cleanName(data.display_name));
    });
  }, [user]);

  async function handleFinish() {
    if (saving) return;
    const chosen = cleanName(name);
    setError(chosen ? '' : 'Type a name first. A nickname is fine.');
    if (!chosen) return;
    setSaving(true);
    try {
      await completeOnboarding(chosen);
    } catch {
      setError('Couldn’t save your name. Check your connection and try again.');
      setSaving(false);
    }
  }

  return (
    <AuthLayout title="What should we call you?" text="This is the name people see on projects you share." onBack={() => navigation.goBack()}>
      <Field
        label="Name" placeholder="Your name" value={name} error={error} autoFocus maxLength={MAX_NAME_LENGTH}
        onChangeText={(t) => { typed.current = true; setName(t); }}
        textContentType="name" autoComplete="name" autoCapitalize="words" returnKeyType="done" onSubmitEditing={handleFinish}
      />
      <Button label="Start my journal" onPress={handleFinish} loading={saving} />
    </AuthLayout>
  );
}
