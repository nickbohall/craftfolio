import { File as ExpoFile } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { track } from '../../lib/analytics';
import { normalizeScan } from '../../lib/materialUtils';
import type { ScanResult } from '../../lib/materialUtils';
import { trace, supabase } from '../../lib/supabase';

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
  trace('scan start ' + uri.slice(-40));
  const small = await manipulateAsync(uri, [{ resize: { width: 1200 } }], { compress: 0.9, format: SaveFormat.JPEG });
  trace('scan resized');
  const bytes = new Uint8Array(await new ExpoFile(small.uri).arrayBuffer());
  trace('scan read ' + bytes.length);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  trace('scan encoded');
  const { data, error } = await supabase.functions.invoke('scan-material-label', { body: { image_base64: btoa(binary), mime_type: 'image/jpeg' } });
  if (error || !data) return null;
  track('label_scanned');
  return normalizeScan(typeof data === 'string' ? JSON.parse(data) : data);
}
