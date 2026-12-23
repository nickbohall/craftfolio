import { useCallback, useRef } from 'react';
import { Alert } from 'react-native';
import { useNavigation, usePreventRemove } from '@react-navigation/native';

/**
 * Asks "Discard changes?" before leaving a screen while `dirty` is true, including by swiping back.
 * While `saving` is true, leaving is blocked, so a save can't finish behind the user's back.
 *
 * Returns `allowNavigation`: call it before `navigation.goBack()` once the save has succeeded.
 */
export function useUnsavedChanges(dirty: boolean, saving = false) {
  const navigation = useNavigation();
  const bypassRef = useRef(false);

  usePreventRemove(dirty || saving, ({ data }) => {
    const leave = () => navigation.dispatch(data.action);
    if (bypassRef.current) return leave();
    if (saving) return;
    Alert.alert('Discard changes?', 'You have unsaved changes. Are you sure you want to leave?', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: leave },
    ]);
  });

  return useCallback(() => {
    bypassRef.current = true;
  }, []);
}
