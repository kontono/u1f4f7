import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { useMutation } from "@tanstack/react-query";
import type { Photo } from "@u1f4f7/core/photo";
import { useState } from "react";
import { useApi } from "./api.tsx";
import { applyMove, heroOf, type Move, moveTo } from "./order.ts";
import { PhotoCard } from "./PhotoCard.tsx";

/** A collection's photos, which can be dragged into a new order (COL-4). */
export function PhotoGrid({
  collectionId,
  photos: saved,
}: {
  collectionId: string;
  photos: Photo[];
}) {
  const { photos, move, error } = usePhotoOrder(collectionId, saved);
  // Where the dragged photo would land if it were dropped now.
  const [preview, setPreview] = useState<Move>();
  const hero = heroOf(preview ? applyMove(photos, preview) : photos);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // Touch and hold, so that swiping still scrolls the page.
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const moveFor = ({ active, over }: Pick<DragEndEvent, "active" | "over">) =>
    over ? moveTo(photos, String(active.id), String(over.id)) : undefined;

  const describe = (id: string | number) => {
    const photo = photos.find((p) => p.id === id);
    return photo ? photo.title || photo.fileName : "The photo";
  };
  const place = (id: string | number) =>
    `position ${photos.findIndex((p) => p.id === id) + 1} of ${photos.length}`;

  return (
    <>
      {error && <p role="alert">{error.message}</p>}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        accessibility={{
          announcements: {
            onDragStart: ({ active }) => `Picked up ${describe(active.id)}.`,
            onDragOver: ({ active, over }) =>
              over ? `${describe(active.id)}: ${place(over.id)}.` : undefined,
            onDragEnd: ({ active, over }) =>
              over
                ? `Dropped ${describe(active.id)} at ${place(over.id)}.`
                : `Dropped ${describe(active.id)}.`,
            onDragCancel: ({ active }) =>
              `${describe(active.id)} is back where it was.`,
          },
        }}
        onDragOver={(event) => setPreview(moveFor(event))}
        onDragCancel={() => setPreview(undefined)}
        onDragEnd={(event) => {
          setPreview(undefined);
          const next = moveFor(event);
          if (next) move(next);
        }}
      >
        <SortableContext items={photos} strategy={rectSortingStrategy}>
          <ul className="photos">
            {photos.map((photo) => (
              <PhotoCard
                key={photo.id}
                photo={photo}
                hero={photo.id === hero}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </>
  );
}

/** Shows moves right away, on top of the saved order, while they are saved. */
function usePhotoOrder(collectionId: string, saved: Photo[]) {
  const api = useApi();
  const [pending, setPending] = useState<Move[]>([]);
  const { mutateAsync, error } = useMutation({
    mutationFn: (move: Move) => api.movePhoto(collectionId, move),
    // One at a time, since each move builds on the one before it.
    scope: { id: `order-${collectionId}` },
  });

  function move(next: Move) {
    setPending((moves) => [...moves, next]);
    mutateAsync(next)
      // `error` has the reason, and the photo goes back to its saved place.
      .catch(() => {})
      .finally(() => setPending((moves) => moves.filter((m) => m !== next)));
  }

  return { photos: pending.reduce(applyMove, saved), move, error };
}
