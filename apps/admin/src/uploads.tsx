import { useQueryClient } from "@tanstack/react-query";
import type { UploadTarget } from "@u1f4f7/core/api";
import { MAX_UPLOAD_BYTES, UPLOAD_TYPES } from "@u1f4f7/core/image";
import type { NewPhoto } from "@u1f4f7/core/photo";
import { createContext, type ReactNode, use, useEffect, useState } from "react";
import { ApiError, useApi } from "./api.tsx";
import { createLimit } from "./limit.ts";

/** A file on its way. It leaves this list once it has been sent. */
export interface Upload {
  id: string;
  collectionId: string;
  file: File;
  /** From 0 to 1. */
  progress: number;
  error?: string;
}

interface Uploads {
  uploads: Upload[];
  add(collectionId: string, files: Iterable<File>): void;
  retry(upload: Upload): void;
  dismiss(id: string): void;
}

const UploadsContext = createContext<Uploads | undefined>(undefined);

export function useUploads(): Uploads {
  const uploads = use(UploadsContext);
  if (!uploads) throw new Error("useUploads needs an UploadsProvider.");
  return uploads;
}

const limit = createLimit(3);

/** Sends files in the background, so you can move between screens. */
export function UploadsProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const queries = useQueryClient();
  const [uploads, setUploads] = useState<Upload[]>([]);
  const busy = uploads.some(({ error }) => error === undefined);

  // Closing the tab would lose these files, so ask first.
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  const change = (id: string, update: Partial<Upload>) =>
    setUploads((all) =>
      all.map((u) => (u.id === id ? { ...u, ...update } : u)),
    );
  const dismiss = (id: string) =>
    setUploads((all) => all.filter((upload) => upload.id !== id));

  async function send({ id, collectionId, file }: Upload) {
    let photoId: string | undefined;
    try {
      const { photo, upload } = await api.startUpload({
        fileName: file.name,
        // `problemWith` has checked that this is an accepted type.
        contentType: file.type as NewPhoto["contentType"],
        collectionIds: [collectionId],
      });
      photoId = photo.id;
      await sendFile(upload, file, (progress) => change(id, { progress }));
      await queries.invalidateQueries({ queryKey: ["collections"] });
      dismiss(id);
    } catch (error) {
      console.error(error);
      change(id, {
        error:
          error instanceof ApiError ? error.message : "The upload didn't work.",
      });
      // Don't leave behind a photo that has no file.
      if (photoId) await api.deletePhoto(photoId).catch(() => {});
    }
  }

  const start = (upload: Upload) => void limit(() => send(upload));

  const value: Uploads = {
    uploads,
    add(collectionId, files) {
      const added = Array.from(files, (file) => ({
        id: crypto.randomUUID(),
        collectionId,
        file,
        progress: 0,
        error: problemWith(file),
      }));
      setUploads((all) => [...all, ...added]);
      added.filter(({ error }) => !error).forEach(start);
    },
    retry(upload) {
      change(upload.id, { error: undefined, progress: 0 });
      start(upload);
    },
    dismiss,
  };
  return <UploadsContext value={value}>{children}</UploadsContext>;
}

/** Why a file can't be uploaded, if it can't. The server checks this too. */
export function problemWith(file: File): string | undefined {
  if (!(UPLOAD_TYPES as readonly string[]).includes(file.type)) {
    return "Only JPEG, PNG, and TIFF files can be uploaded.";
  }
  if (file.size > MAX_UPLOAD_BYTES) return "This file is larger than 50 MB.";
  if (file.size === 0) return "This file is empty.";
  return undefined;
}

/** Uses XMLHttpRequest because `fetch` can't report upload progress. */
function sendFile(
  { url, fields }: UploadTarget,
  file: File,
  onProgress: (progress: number) => void,
): Promise<void> {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  // S3 ignores anything after the file, so it goes last.
  form.append("file", file);

  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.upload.onprogress = ({ loaded, total }) =>
      onProgress(loaded / total);
    request.onload = () =>
      request.status < 300
        ? resolve()
        : reject(new Error(`The file was refused (${request.status}).`));
    request.onerror = () => reject(new Error("The connection was lost."));
    request.open("POST", url);
    request.send(form);
  });
}
