import { File as ExpoFile } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as SecureStore from 'expo-secure-store';
import { Alert } from 'react-native';
import { track } from '../../lib/analytics';
import { normalizeScan } from '../../lib/materialUtils';
import type { ScanResult } from '../../lib/materialUtils';
import { supabase } from '../../lib/supabase';

/**
 * Asks before the first label photo goes to an outside AI company, as the App Store requires (5.1.2).
 * Remembers a yes for each account on this phone, and asks again after a no.
 */
export async function mayReadLabels(userId: string): Promise<boolean> {
  const key = `craftfolio.label-ai.${userId}`;
  if (await SecureStore.getItemAsync(key).catch(() => null)) return true;
  const yes = await new Promise<boolean>((resolve) =>
    Alert.alert(
      'Let AI read your labels?',
      'Your label photo is sent to Anthropic, the company whose AI reads it. They delete it within 30 days and don’t train their AI on it.',
      [
        { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Allow', onPress: () => resolve(true) },
      ],
    ));
  if (yes) await SecureStore.setItemAsync(key, 'yes').catch(() => {});
  return yes;
}

/** Takes a photo of a label, or picks one if the camera isn't allowed. Null if the person backs out. */
export async function takeLabelPhoto(): Promise<string | null> {
  const { status } = await ImagePicker.requestCameraPermissionsAsync();
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.5, allowsEditing: false };
  const result = status === 'granted' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  return result.canceled ? null : result.assets?.[0]?.uri ?? null;
}

/** Reads a label photo through the scan-material-label function. Null if it couldn't be reached. */
export async function readLabel(uri: string): Promise<ScanResult | null> {
  // 1200px wide keeps the small print readable without a big upload.
  const small = await manipulateAsync(uri, [{ resize: { width: 1200 } }], { compress: 0.9, format: SaveFormat.JPEG });
  const bytes = new Uint8Array(await new ExpoFile(small.uri).arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const { data, error } = await supabase.functions.invoke('scan-material-label', { body: { image_base64: btoa(binary), mime_type: 'image/jpeg' } });
  if (error || !data) return null;
  track('label_scanned');
  return normalizeScan(typeof data === 'string' ? JSON.parse(data) : data);
}
