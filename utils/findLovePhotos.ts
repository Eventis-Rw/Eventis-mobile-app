/** Persisted order: profile picture, background picture, then up to two extras. */
export const LOVE_PHOTO_SLOTS = [
  { label: "Profile picture", required: true, aspectRatio: 1, circular: true },
  { label: "Background picture", required: true, aspectRatio: 16 / 9, circular: false },
  { label: "Extra picture 1", required: false, aspectRatio: 4 / 5, circular: false },
  { label: "Extra picture 2", required: false, aspectRatio: 4 / 5, circular: false },
] as const;

export function validateLovePhotos(photos: readonly string[]): string | undefined {
  if (!photos[0]?.trim()) return "Add a profile picture.";
  if (!photos[1]?.trim()) return "Add a background picture.";
  if (photos.length > LOVE_PHOTO_SLOTS.length) return "Add at most four pictures: a profile picture, a background, and two extras.";
  if (photos.some((photo) => !photo.trim())) return "Remove or replace empty extra pictures.";
  return undefined;
}

function compactExtras(photos: string[]): string[] {
  return [photos[0] ?? "", photos[1] ?? "", ...photos.slice(2).filter(Boolean)].slice(0, LOVE_PHOTO_SLOTS.length);
}

export function setLovePhoto(photos: readonly string[], index: number, uri: string): string[] {
  const next = [...photos];
  next[index] = uri;
  return compactExtras(next);
}

export function removeLovePhoto(photos: readonly string[], index: number): string[] {
  const next = [...photos];
  if (index < 2) next[index] = "";
  else next.splice(index, 1);
  return compactExtras(next);
}
