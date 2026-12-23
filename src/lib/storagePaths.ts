const PUBLIC_PHOTO_MARKER = '/object/public/project-photos/';

/** Path inside the project-photos bucket for a public photo URL, or null if it isn't one. */
export function extractStoragePath(publicUrl: string): string | null {
  const idx = publicUrl.indexOf(PUBLIC_PHOTO_MARKER);
  if (idx === -1) return null;
  return publicUrl.slice(idx + PUBLIC_PHOTO_MARKER.length) || null;
}
