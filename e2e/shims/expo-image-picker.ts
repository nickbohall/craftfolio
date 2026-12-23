// Tests steer this through window.__picker: { cancel, denyCamera, count, uris }.
const opts = () => (window as any).__picker ?? {};
let n = 0;
async function pick(multiple: boolean) {
  const o = opts();
  if (o.cancel) return { canceled: true, assets: null };
  const count = multiple ? (o.count ?? 2) : 1;
  const uris: string[] = o.uris ?? Array.from({ length: count }, () => `${location.origin}/test/photos/${n++}`);
  return { canceled: false, assets: uris.map((uri) => ({ uri, width: 600, height: 800 })) };
}
export const requestCameraPermissionsAsync = async () => ({ status: opts().denyCamera ? 'denied' : 'granted' });
export const requestMediaLibraryPermissionsAsync = async () => ({ status: 'granted' });
export const launchCameraAsync = async (_o?: unknown) => pick(false);
export const launchImageLibraryAsync = async (o?: any) => pick(!!o?.allowsMultipleSelection);
