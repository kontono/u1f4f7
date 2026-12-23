/**
 * Crossfades between pages without reloading, so the header stays put and its
 * panel can close while the page behind it changes. Browsers without the
 * Navigation API load pages normally.
 */
import { markCurrentPage, setPanelOpen } from "./header.ts";

async function loadPage(url: string, signal: AbortSignal): Promise<Document> {
  const response = await fetch(url, { signal });
  if (!response.headers.get("content-type")?.startsWith("text/html")) {
    throw new Error(`${url} is not a page.`);
  }
  return new DOMParser().parseFromString(await response.text(), "text/html");
}

/** Crossfades to the new page. Without browser support, just switches to it. */
async function showPage(page: Document) {
  const update = () => {
    setPanelOpen(false);
    document
      .querySelector("main")!
      .replaceWith(document.adoptNode(page.querySelector("main")!));
    document.title = page.title;
    markCurrentPage();
    window.scrollTo(0, 0);
    document.querySelector("main")!.focus({ preventScroll: true });
  };

  if (!("startViewTransition" in document)) {
    update();
    return;
  }
  const transition = document.startViewTransition(update);
  // The browser may skip the animation, such as in a background tab.
  transition.ready.catch(() => {});
  await transition.updateCallbackDone;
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

    if (url.pathname === location.pathname) {
      setPanelOpen(false);
      event.intercept({ focusReset: "manual" });
      return;
    }

    event.intercept({
      focusReset: "manual",
      // Every page opens at the top, even when going back. Browsers restore the
      // scroll position too late, after the crossfade has started.
      scroll: "manual",
      async handler() {
        try {
          const page = await loadPage(url.href, event.signal);
          await showPage(page);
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
