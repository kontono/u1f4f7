import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useMutation } from "@tanstack/react-query";
import { imageKey, imageWidths } from "@u1f4f7/core/image";
import type { Photo } from "@u1f4f7/core/photo";
import { useState } from "react";
import { useApi } from "./api.tsx";
import { CollectionsMenu } from "./CollectionsMenu.tsx";
import { EditableText } from "./EditableText.tsx";
import { FieldHeading } from "./FieldHeading.tsx";

const STATUS = {
  uploading: "Uploading…",
  processing: "Processing…",
  failed: "Failed",
};

interface Props {
  photo: Photo;
  /** The photo that opens the collection's page. */
  hero: boolean;
}

export function PhotoCard({ photo, hero }: Props) {
  const api = useApi();
  const {
    attributes,
    isDragging,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id: photo.id });
  // The button that the menu of collections is open from.
  const [menuButton, setMenuButton] = useState<HTMLElement>();
  const name = photo.title || photo.fileName;
  const remove = useMutation({ mutationFn: () => api.deletePhoto(photo.id) });

  function confirmDelete() {
    const question = `Delete ${name}? It will be removed from every collection, and this can't be undone.`;
    if (window.confirm(question)) remove.mutate();
  }

  return (
    <li
      ref={setNodeRef}
      className={`photo${hero ? " hero" : ""}${isDragging ? " moving" : ""}`}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
      }}
    >
      {photo.status === "ready" ? (
        <div
          ref={setActivatorNodeRef}
          className="handle"
          {...attributes}
          {...listeners}
          aria-label={`Move ${name}${hero ? " (first photo)" : ""}`}
        >
          <img
            src={`/${imageKey(photo, imageWidths(photo.width)[0]!, "avif")}`}
            alt={photo.alt}
            width={photo.width}
            height={photo.height}
            loading="lazy"
            // The browser's own image dragging would get in the way.
            draggable={false}
            style={{ backgroundImage: `url(${photo.placeholder})` }}
          />
        </div>
      ) : (
        <div className="pending" role="status">
          <strong>{STATUS[photo.status]}</strong>
          {photo.status === "failed" && <span>{photo.failureReason}</span>}
        </div>
      )}
      <EditableText
        label="Title"
        value={name}
        maxLength={200}
        onSave={(title) => api.updatePhoto(photo.id, { title })}
      />
      <div>
        <FieldHeading
          title="Caption"
          info="Provide exposition or additional context for this photograph."
        />
        <EditableText
          label="Caption"
          value={photo.caption}
          maxLength={2000}
          emptyText="No caption"
          multiline
          onSave={(caption) => api.updatePhoto(photo.id, { caption })}
        />
      </div>
      <div>
        <FieldHeading
          title="Alt Text"
          info="This should be a literal description of the image contents, for screen readers and search engines."
        />
        <EditableText
          label="Alt text"
          value={photo.alt}
          maxLength={1000}
          emptyText="No alt text"
          multiline
          onSave={(alt) => api.updatePhoto(photo.id, { alt })}
        />
      </div>
      <div className="actions">
        <button
          type="button"
          className="icon"
          aria-expanded={menuButton !== undefined}
          aria-label={`Choose collections for ${name}`}
          title="Collections"
          onClick={({ currentTarget }) =>
            setMenuButton((open) => (open ? undefined : currentTarget))
          }
        >
          <Icon path="M8 4h12v12H8zM16 20H4V8M14 7v6M11 10h6" />
        </button>
        <button
          type="button"
          className="icon danger"
          aria-label={`Delete ${name}`}
          title="Delete"
          disabled={remove.isPending}
          onClick={confirmDelete}
        >
          <Icon path="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
        </button>
      </div>
      {menuButton && (
        <CollectionsMenu
          photo={photo}
          button={menuButton}
          onClose={() => setMenuButton(undefined)}
        />
      )}
      {remove.error && <p role="alert">{remove.error.message}</p>}
    </li>
  );
}

function Icon({ path }: { path: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}
