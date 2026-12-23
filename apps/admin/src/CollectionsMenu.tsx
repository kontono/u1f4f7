import { useMutation, useQuery } from "@tanstack/react-query";
import type { Collection } from "@u1f4f7/core/collection";
import type { Photo } from "@u1f4f7/core/photo";
import { useEffect, useLayoutEffect, useRef } from "react";
import { useApi } from "./api.tsx";

interface Props {
  photo: Photo;
  /** The button that the menu opens from. */
  button: HTMLElement;
  onClose(): void;
}

/** Chooses which collections a photo is in. Each change saves right away. */
export function CollectionsMenu({ photo, button, onClose }: Props) {
  const api = useApi();
  const all = useQuery(api.collections());
  const chosen = useQuery(api.photoCollections(photo.id));
  const error = all.error ?? chosen.error;
  const menu = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    // Shown above everything else on the page, whatever it overlaps.
    menu.current!.showPopover();
    placeBelow(menu.current!, button);
    menu.current!.focus({ preventScroll: true });
  }, [button]);

  const isOutside = (target: EventTarget | null) =>
    target instanceof Node &&
    !menu.current?.contains(target) &&
    // The button closes the menu itself.
    !button.contains(target);

  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (isOutside(event.target)) onClose();
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  });

  return (
    <div
      ref={menu}
      popover="manual"
      className="menu"
      role="group"
      aria-label={`Collections for ${photo.title || photo.fileName}`}
      tabIndex={-1}
      onBlur={(event) => {
        if (isOutside(event.relatedTarget)) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        button.focus();
        onClose();
      }}
    >
      {error && <p role="alert">{error.message}</p>}
      {all.data?.collections.map((collection) => (
        <Choice
          key={collection.id}
          photoId={photo.id}
          collection={collection}
          chosen={chosen.data?.collectionIds}
        />
      ))}
    </div>
  );
}

function Choice({
  photoId,
  collection: { id, title },
  chosen,
}: {
  photoId: string;
  collection: Collection;
  /** The collections the photo is in, once they have loaded. */
  chosen: string[] | undefined;
}) {
  const api = useApi();
  const change = useMutation({
    mutationFn: (add: boolean) =>
      add ? api.addToCollection(id, photoId) : api.takeOut(id, photoId),
  });
  const saved = chosen?.includes(id) ?? false;
  const last = saved && chosen?.length === 1;

  return (
    <>
      <label
        title={last ? "Every photo needs at least one collection." : undefined}
      >
        <input
          type="checkbox"
          // Shows the new choice while it is being saved.
          checked={change.isPending ? change.variables : saved}
          disabled={!chosen || (last && !change.isPending)}
          onChange={(event) => {
            if (!change.isPending) change.mutate(event.target.checked);
          }}
        />
        {title}
      </label>
      {change.error && <p role="alert">{change.error.message}</p>}
    </>
  );
}

/**
 * Puts the menu under the button, or above it if there's more room there. The
 * position is on the page, not the screen, so that it scrolls along.
 */
function placeBelow(menu: HTMLElement, button: HTMLElement) {
  const gap = 4;
  const edge = 8;
  const { left, top, bottom } = button.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = menu;
  const { clientWidth, clientHeight } = document.documentElement;
  const fits = bottom + gap + height <= clientHeight;
  const y =
    fits || top < clientHeight - bottom ? bottom + gap : top - gap - height;
  const x = Math.max(edge, Math.min(left, clientWidth - width - edge));
  menu.style.left = `${x + window.scrollX}px`;
  menu.style.top = `${y + window.scrollY}px`;
}
