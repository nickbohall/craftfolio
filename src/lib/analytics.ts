import { Platform } from 'react-native';
import appConfig from '../../app.json';
import { supabase } from './supabase';

export const APP_VERSION: string = appConfig.expo.version;

/** Must match the check constraint in supabase/migrations/00006_app_events.sql. */
export type AppEvent =
  | 'app_open'
  | 'upgrade_viewed'
  | 'purchase_started'
  | 'purchase_completed'
  | 'label_scanned'
  | 'project_shared'
  | 'portfolio_shared';

/** Records that a signed-in user reached something. Never blocks or breaks the UI. */
export async function track(name: AppEvent): Promise<void> {
  if (__DEV__) return;
  try {
    await supabase
      .from('app_events')
      .insert({ name, platform: Platform.OS, app_version: APP_VERSION });
  } catch {
    // Analytics is best-effort.
  }
}
