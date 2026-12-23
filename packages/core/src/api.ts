/** What the admin API returns, shared with the admin app. Types only. */
import type { Collection } from "./collection.ts";
import type { Photo } from "./photo.ts";

/** Where the browser sends a file, and the form fields to send with it. */
export interface UploadTarget {
  url: string;
  fields: Record<string, string>;
}

export interface CollectionList {
  collections: Collection[];
  featuredId?: string;
}

export interface CollectionWithPhotos {
  collection: Collection;
  photos: Photo[];
}

/** The collections a photo is in. */
export interface PhotoCollections {
  collectionIds: string[];
}

export interface StartedUpload {
  photo: Photo;
  upload: UploadTarget;
}
