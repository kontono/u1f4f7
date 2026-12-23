import { queryOptions } from "@tanstack/react-query";
import type {
  CollectionList,
  CollectionWithPhotos,
  PhotoCollections,
  StartedUpload,
} from "@u1f4f7/core/api";
import type { Collection, CollectionChanges } from "@u1f4f7/core/collection";
import type { NewPhoto, Photo, PhotoDetails } from "@u1f4f7/core/photo";
import type { Move } from "./order.ts";

export type SendRequest = <T>(
  method: string,
  path: string,
  options?: { body?: unknown; signal?: AbortSignal },
) => Promise<T>;

export type ApiClient = ReturnType<typeof createApiClient>;

/** Everything the admin API can do. Components get this from `useApi`. */
export function createApiClient(send: SendRequest) {
  return {
    // To load data, pass these to `useQuery`.
    collections: () =>
      queryOptions({
        queryKey: ["collections"],
        queryFn: ({ signal }) =>
          send<CollectionList>("GET", "/collections", { signal }),
      }),

    /** A collection and its photos, reloaded while any are processing. */
    collection: (id: string) =>
      queryOptions({
        queryKey: ["collections", id],
        queryFn: ({ signal }) =>
          send<CollectionWithPhotos>("GET", `/collections/${id}`, { signal }),
        refetchInterval: ({ state }) =>
          state.data?.photos.some(isInProgress) ? 3000 : false,
      }),

    photoCollections: (id: string) =>
      queryOptions({
        queryKey: ["photos", id, "collections"],
        queryFn: ({ signal }) =>
          send<PhotoCollections>("GET", `/photos/${id}/collections`, {
            signal,
          }),
      }),

    // To save data, call these from `useMutation`.
    createCollection: (title: string) =>
      send<Collection>("POST", "/collections", { body: { title } }),

    updateCollection: (id: string, changes: CollectionChanges) =>
      send<Collection>("PATCH", `/collections/${id}`, { body: changes }),

    addToCollection: (id: string, photoId: string) =>
      send<void>("POST", `/collections/${id}/photos`, { body: { photoId } }),

    takeOut: (id: string, photoId: string) =>
      send<void>("DELETE", `/collections/${id}/photos/${photoId}`),

    movePhoto: (collectionId: string, { photoId, afterId }: Move) =>
      send<void>("PUT", `/collections/${collectionId}/photos/${photoId}`, {
        body: { afterId },
      }),

    featureCollection: (id: string) =>
      send<void>("PUT", `/settings/featured/${id}`),

    startUpload: (photo: NewPhoto) =>
      send<StartedUpload>("POST", "/photos", { body: photo }),

    updatePhoto: (id: string, details: PhotoDetails) =>
      send<Photo>("PATCH", `/photos/${id}`, { body: details }),

    deletePhoto: (id: string) => send<void>("DELETE", `/photos/${id}`),
  };
}

const GIVE_UP_MS = 20 * 60 * 1000;

/** False for an upload that was abandoned, so we don't wait for it forever. */
function isInProgress({ status, createdAt }: Photo): boolean {
  const unfinished = status === "uploading" || status === "processing";
  return unfinished && Date.now() - Date.parse(createdAt) < GIVE_UP_MS;
}
