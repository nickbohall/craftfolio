import { extractStoragePath } from '../../lib/storagePaths';
import { supabase } from '../../lib/supabase';

/** Deletes uploaded photo files. Best effort: a leftover file is invisible to the user. */
export async function removePhotoFiles(urls: string[]) {
  const paths = urls.map(extractStoragePath).filter((p): p is string => p !== null);
  if (paths.length) await supabase.storage.from('project-photos').remove(paths).catch(() => {});
}
