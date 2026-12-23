import { Alert, Share } from 'react-native';
import { supabase } from './supabase';
import { track } from './analytics';

const SITE = 'https://getcraftfolio.com';

/** Ask before a private project goes public. Resolves false if they back out. */
function confirmMakePublic(): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      'Make this project public?',
      'Anyone with the link can see its photos, notes, materials and who it was made for. It also appears on your portfolio page. You can make it private again when you edit it.',
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Make public', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** Share a project's page, making it public first if needed. Returns whether it is public afterwards. */
export async function shareProject(projectId: string, isPublic: boolean): Promise<boolean> {
  // It may have been changed on another device since this screen loaded. If that can't be checked, go by the screen.
  const { data: latest } = await supabase.from('projects').select('is_shareable').eq('id', projectId).maybeSingle();
  if (!(latest?.is_shareable ?? isPublic)) {
    if (!(await confirmMakePublic())) return false;
    const { data, error } = await supabase.from('projects').update({ is_shareable: true }).eq('id', projectId).select('id');
    if (error || !data?.length) {
      // The change may have gone through with only the reply lost, so look before saying it is still private.
      const now = await supabase.from('projects').select('is_shareable').eq('id', projectId).maybeSingle();
      Alert.alert('Couldn’t share', now.error
        ? 'Check your connection. This project may already be public; open Edit to check.'
        : 'Check your connection and try again.');
      return now.data?.is_shareable ?? false;
    }
  }
  const url = `${SITE}/p/${projectId}`;
  track('project_shared');
  await Share.share({ message: `Look what I made: ${url}`, url }).catch(() => {});
  return true;
}

/** Share the portfolio page. With nothing public yet the page would not exist, so explain that instead. */
export async function sharePortfolio(userId: string, slug: string | null) {
  const { count, error } = await supabase
    .from('projects').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('is_shareable', true);
  if (error) {
    Alert.alert('Couldn’t share', 'Check your connection and try again.');
    return;
  }
  if (!count) {
    Alert.alert('Nothing public yet', 'Your portfolio shows the projects you make public. Open a project and tap Share to add your first one.');
    return;
  }
  const url = `${SITE}/u/${slug ?? userId}`;
  track('portfolio_shared');
  await Share.share({ message: `Check out my craft portfolio: ${url}`, url }).catch(() => {});
}
