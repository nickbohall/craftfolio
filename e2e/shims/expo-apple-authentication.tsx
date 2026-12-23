// @ts-nocheck
import React from 'react';
import { Pressable, Text } from 'react-native-web';
export const AppleAuthenticationScope = { FULL_NAME: 0, EMAIL: 1 };
export const AppleAuthenticationButtonType = { SIGN_IN: 0, CONTINUE: 1, SIGN_UP: 2 };
export const AppleAuthenticationButtonStyle = { WHITE: 0, WHITE_OUTLINE: 1, BLACK: 2 };
export const isAvailableAsync = async () => true;
export const signInAsync = async () => { throw Object.assign(new Error('Canceled'), { code: 'ERR_REQUEST_CANCELED' }); };
export function AppleAuthenticationButton({ style, onPress, cornerRadius, buttonType }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[{ backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', borderRadius: cornerRadius }, style]}>
      <Text style={{ color: '#fff', fontSize: 17, fontWeight: '600' }}>{buttonType === 2 ? 'Sign up with Apple' : 'Sign in with Apple'}</Text>
    </Pressable>
  );
}
