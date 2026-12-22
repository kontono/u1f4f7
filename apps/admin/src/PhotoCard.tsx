import { useMutation } from "@tanstack/react-query";
import { imageKey, imageWidths } from "@u1f4f7/core/image";
import type { Photo } from "@u1f4f7/core/photo";
import { type FormEvent, useState } from "react";
import { useApi } from "./api.tsx";

const STATUS = {
  uploading: "Uploading…",
  processing: "Processing…",
  failed: "Failed",
};

export function PhotoCard({ photo }: { photo: Photo }) {
  const api = useApi();
  const remove = useMutation({ mutationFn: () => api.deletePhoto(photo.id) });

  function confirmDelete() {
    const question = `Delete ${photo.fileName}? It will be removed from every collection, and this can't be undone.`;
    if (window.confirm(question)) remove.mutate();
  }

  return (
    <li className="photo">
      {photo.status === "ready" ? (
        <img
          src={`/${imageKey(photo, imageWidths(photo.width)[0]!, "avif")}`}
          alt={photo.alt}
          width={photo.width}
          height={photo.height}
          loading="lazy"
          style={{ backgroundImage: `url(${photo.placeholder})` }}
        />
      ) : (
        <div className="pending" role="status">
          <strong>{STATUS[photo.status]}</strong>
          {photo.status === "failed" && <span>{photo.failureReason}</span>}
        </div>
      )}
      <div className="row">
        <span className="name" title={photo.fileName}>
          {photo.fileName}
        </span>
        <button
          type="button"
          className="quiet"
          aria-label={`Delete ${photo.fileName}`}
          disabled={remove.isPending}
          onClick={confirmDelete}
        >
          Delete
        </button>
      </div>
      {remove.error && <p role="alert">{remove.error.message}</p>}
      {photo.status !== "failed" && <AltText photo={photo} />}
    </li>
  );
}

function AltText({ photo }: { photo: Photo }) {
  const api = useApi();
  const [alt, setAlt] = useState(photo.alt);
  const save = useMutation({
    mutationFn: () => api.updatePhoto(photo.id, { alt }),
  });
  const changed = alt.trim() !== photo.alt;

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <form onSubmit={submit}>
      <label>
        <small>
          Description for screen readers{!photo.alt && " (missing)"}
        </small>
        <textarea
          rows={2}
          maxLength={1000}
          value={alt}
          onChange={(event) => setAlt(event.target.value)}
        />
      </label>
      {changed && (
        <button type="submit" disabled={save.isPending}>
          Save
        </button>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
    </form>
  );
}
