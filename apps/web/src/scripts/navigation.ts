/**
 * Crossfades between pages without reloading, so the header stays put and its
 * panel can close while the page behind it changes. Browsers without the
 * Navigation API load pages normally.
 */
import { markCurrentPage, setPanelOpen } from "./header.ts";

const FADE = { duration: 500, easing: "ease", fill: "both" } as const;

async function loadPage(url: string, signal: AbortSignal): Promise<Document> {
  const response = await fetch(url, { signal });
  if (!response.headers.get("content-type")?.startsWith("text/html")) {
    throw new Error(`${url} is not a page.`);
  }
  return new DOMParser().parseFromString(await response.text(), "text/html");
}

/** Puts the new page in place, with the old one fading out in front of it. */
function showPage(page: Document, scroll: () => void) {
  const old = document.querySelector<HTMLElement>("main:not(.leaving)")!;
  const next = document.adoptNode(page.querySelector("main")!);
  const { scrollY } = window;
  const width = `${old.clientWidth}px`;

  old.before(next);
  // The old page becomes its own scroll area, so it looks exactly as it did.
  old.classList.add("leaving");
  old.style.width = width;
  old.inert = true;
  old.scrollTop = scrollY;

  document.title = page.title;
  markCurrentPage();
  scroll();
  next.focus({ preventScroll: true });

  next.animate({ opacity: [0, 1] }, { ...FADE, fill: "none" });
  void old
    .animate({ opacity: [1, 0] }, FADE)
    .finished.finally(() => old.remove());
}

if ("navigation" in window) {
  navigation.addEventListener("navigate", (event) => {
    const url = new URL(event.destination.url);
    if (
      !event.canIntercept ||
      event.hashChange ||
      event.downloadRequest !== null ||
      event.formData ||
      event.navigationType === "reload" ||
      url.pathname.startsWith("/images/")
    ) {
      return;
    }

    setPanelOpen(false);
    const samePage = url.pathname === location.pathname;
    event.intercept({
      focusReset: "manual",
      async handler() {
        if (samePage) return;
        try {
          const page = await loadPage(url.href, event.signal);
          showPage(page, () => event.scroll());
        } catch (error) {
          if (event.signal.aborted) return;
          console.error(error);
          // The address has already changed, so this loads the new page.
          location.reload();
        }
      },
    });
  });
}
