import { extractStoragePath } from '../../lib/storagePaths';

describe('extractStoragePath', () => {
  it('returns the path inside the bucket', () => {
    expect(
      extractStoragePath('https://x.supabase.co/storage/v1/object/public/project-photos/user-1/a.jpg'),
    ).toBe('user-1/a.jpg');
  });

  it('returns null for anything outside the bucket', () => {
    expect(extractStoragePath('https://example.com/a.jpg')).toBeNull();
    expect(extractStoragePath('https://x.supabase.co/storage/v1/object/public/project-photos/')).toBeNull();
  });
});
