/** Keys of the items in the table. SPEC.md section 4 lists them all. */
export const photoKey = (id: string) => ({ PK: `PHOTO#${id}`, SK: "META" });
export const collectionKey = (id: string) => ({ PK: `COL#${id}`, SK: "META" });
export const slugKey = (slug: string) => ({ PK: `SLUG#${slug}`, SK: "META" });

export const SETTINGS_KEY = { PK: "SITE", SK: "SETTINGS" };

export const membershipKey = (collectionId: string, photoId: string) => ({
  PK: `COL#${collectionId}`,
  SK: `PHOTO#${photoId}`,
});

/** "This photo is in this collection, at this position." */
export const membership = (
  collectionId: string,
  photoId: string,
  rank: string,
) => ({
  ...membershipKey(collectionId, photoId),
  GSI1PK: `COL#${collectionId}`,
  GSI1SK: `${rank}#${photoId}`,
  GSI2PK: `PHOTO#${photoId}`,
  rank,
});
