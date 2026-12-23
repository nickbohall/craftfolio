import { extractStoragePath } from '../../lib/storagePaths';
import { supabase } from '../../lib/supabase';

/** Deletes uploaded photo files. Best effort: a leftover file is invisible to the user. */
async function removePaths(paths: string[]) {
  if (paths.length) await supabase.storage.from('project-photos').remove(paths).catch(() => {});
}

export const removePhotoFiles = (urls: string[]) => removePaths(urls.map(extractStoragePath).filter((p): p is string => p !== null));

/** The same for photos uploaded with a fixed name, whose upload may have worked without our hearing about it. */
export const removeNamedPhotoFiles = (userId: string, names: string[]) => removePaths(names.map((name) => `${userId}/${name}.jpg`));
