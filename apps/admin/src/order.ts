import type { Photo } from "@u1f4f7/core/photo";

/** Puts a photo right after another one, or at the top if that is null. */
export interface Move {
  photoId: string;
  afterId: string | null;
}

/** The order after a move. Unchanged if either photo is missing. */
export function applyMove<T extends { id: string }>(
  items: T[],
  { photoId, afterId }: Move,
): T[] {
  const moved = items.find(({ id }) => id === photoId);
  const rest = items.filter(({ id }) => id !== photoId);
  const before = afterId && rest.findIndex(({ id }) => id === afterId);
  if (!moved || before === -1) return items;
  return rest.toSpliced(typeof before === "number" ? before + 1 : 0, 0, moved);
}

/** The move that results from dropping one photo in another's place. */
export function moveTo(
  items: { id: string }[],
  photoId: string,
  targetId: string,
): Move | undefined {
  const from = items.findIndex(({ id }) => id === photoId);
  const to = items.findIndex(({ id }) => id === targetId);
  if (from < 0 || to < 0 || from === to) return undefined;
  // Moving down, the photo passes its target. Moving up, it lands before it.
  const after = items[from < to ? to : to - 1];
  return { photoId, afterId: after?.id ?? null };
}

/** The photo that opens the collection's page: the first that can be shown. */
export function heroOf(photos: Photo[]): string | undefined {
  return photos.find(({ status }) => status === "ready")?.id;
}
