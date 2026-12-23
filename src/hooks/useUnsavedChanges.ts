import { useEffect, useRef, useCallback } from 'react';
import { Alert } from 'react-native';
import { useNavigation } from '@react-navigation/native';

/**
 * Prompts "Discard changes?" when the user tries to navigate back
 * while `dirty` is true.
 *
 * While `saving` is true, leaving is blocked, so a save can't finish behind the user's back.
 *
 * Returns `allowNavigation` — call it before `navigation.goBack()`
 * to bypass the prompt, only once the save has succeeded.
 */
export function useUnsavedChanges(dirty: boolean, saving = false) {
  const navigation = useNavigation();
  const bypassRef = useRef(false);

  const allowNavigation = useCallback(() => {
    bypassRef.current = true;
  }, []);

  useEffect(() => {
    if (!dirty && !saving) return;

    const unsubscribe = navigation.addListener('beforeRemove', (e) => {
      if (bypassRef.current) return;
      e.preventDefault();
      if (saving) return;
      Alert.alert(
        'Discard changes?',
        'You have unsaved changes. Are you sure you want to leave?',
        [
          { text: 'Keep Editing', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: () => navigation.dispatch(e.data.action) },
        ]
      );
    });

    return unsubscribe;
  }, [dirty, saving, navigation]);

  return allowNavigation;
}
