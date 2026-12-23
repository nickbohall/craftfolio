import React, { useState } from 'react';
import type { TextInputProps } from 'react-native';
import { Field, IconButton } from '../../components/ui';
import { Colors } from '../../constants/colors';

export function PasswordField({ label = 'Password', isNew, ...input }: TextInputProps & { label?: string; isNew?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <Field
      label={label} placeholder={isNew ? 'At least 8 characters' : 'Your password'} secureTextEntry={!shown}
      autoCapitalize="none" autoCorrect={false}
      textContentType={isNew ? 'newPassword' : 'password'} autoComplete={isNew ? 'new-password' : 'current-password'}
      {...input}
      right={<IconButton icon={shown ? 'eye-off-outline' : 'eye-outline'} label={shown ? 'Hide password' : 'Show password'} color={Colors.textTertiary} onPress={() => setShown(!shown)} style={{ width: 44, height: 44, marginRight: 4 }} />}
    />
  );
}
