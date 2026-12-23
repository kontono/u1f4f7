import { useMutation, useQuery } from "@tanstack/react-query";
import type { Collection } from "@u1f4f7/core/collection";
import { type DragEvent, useState } from "react";
import { Link, useParams } from "react-router";
import { useApi } from "./api.tsx";
import { EditableText } from "./EditableText.tsx";
import { PhotoGrid } from "./PhotoGrid.tsx";
import { problemWith, useUploads } from "./uploads.tsx";

export function CollectionPage() {
  const { id = "" } = useParams();
  const api = useApi();
  const { data, error } = useQuery(api.collection(id));

  return (
    <>
      <p>
        <Link to="/">← Collections</Link>
      </p>
      {error && <p role="alert">{error.message}</p>}
      {!data && !error && <p role="status">Loading…</p>}
      {data && (
        <>
          <h1>
            <EditableText
              // Another collection starts with its own, closed field.
              key={id}
              label="Collection name"
              value={data.collection.title}
              maxLength={200}
              onSave={(title) => api.updateCollection(id, { title })}
            />
          </h1>
          <Visibility collection={data.collection} />
          <UploadArea collectionId={id} />
          {data.photos.length === 0 && <p>No photos yet.</p>}
          <PhotoGrid key={id} collectionId={id} photos={data.photos} />
        </>
      )}
    </>
  );
}

function Visibility({
  collection: { id, status },
}: {
  collection: Collection;
}) {
  const api = useApi();
  const { data } = useQuery(api.collections());
  const setStatus = useMutation({
    mutationFn: (next: Collection["status"]) =>
      api.updateCollection(id, { status: next }),
  });
  const feature = useMutation({ mutationFn: () => api.featureCollection(id) });
  const error = setStatus.error ?? feature.error;
  const published = status === "published";
  const featured = data?.featuredId === id;

  return (
    <div className="row">
      <span className="tag">{published ? "Published" : "Draft"}</span>
      {featured && <span className="tag">Featured on the home page</span>}
      {!featured && (
        <button
          type="button"
          disabled={setStatus.isPending || !data}
          onClick={() => setStatus.mutate(published ? "draft" : "published")}
        >
          {published ? "Unpublish" : "Publish"}
        </button>
      )}
      {published && !featured && (
        <button
          type="button"
          disabled={feature.isPending || !data}
          onClick={() => feature.mutate()}
        >
          Feature on the home page
        </button>
      )}
      {error && <p role="alert">{error.message}</p>}
    </div>
  );
}

function UploadArea({ collectionId }: { collectionId: string }) {
  const { uploads, add, retry, dismiss } = useUploads();
  const [dragging, setDragging] = useState(false);
  const mine = uploads.filter((u) => u.collectionId === collectionId);

  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    add(collectionId, event.dataTransfer.files);
  }

  return (
    <>
      <label
        className={dragging ? "drop dragging" : "drop"}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
      >
        <span>Drop photos here, or choose files</span>
        <small>JPEG, PNG, or TIFF, up to 50 MB each</small>
        <input
          type="file"
          multiple
          accept="image/jpeg,image/png,image/tiff"
          onChange={(event) => {
            add(collectionId, event.target.files ?? []);
            // Allows choosing the same file again.
            event.target.value = "";
          }}
        />
      </label>
      {mine.length > 0 && (
        <ul className="uploads" aria-label="Uploads">
          {mine.map((upload) => (
            <li key={upload.id}>
              <span className="name">{upload.file.name}</span>
              {upload.error === undefined ? (
                <progress
                  value={upload.progress}
                  aria-label={`Uploading ${upload.file.name}`}
                />
              ) : (
                <>
                  <span role="alert">{upload.error}</span>
                  {!problemWith(upload.file) && (
                    <button
                      type="button"
                      className="quiet"
                      onClick={() => retry(upload)}
                    >
                      Try again
                    </button>
                  )}
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => dismiss(upload.id)}
                  >
                    Dismiss
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
