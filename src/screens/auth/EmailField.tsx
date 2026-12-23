import React from 'react';
import type { TextInputProps } from 'react-native';
import { Field } from '../../components/ui';

export function EmailField(props: TextInputProps) {
  return (
    <Field
      label="Email" placeholder="Your email address" keyboardType="email-address" autoCapitalize="none" autoCorrect={false}
      textContentType="emailAddress" autoComplete="email" {...props}
    />
  );
}
