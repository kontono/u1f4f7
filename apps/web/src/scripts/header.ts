/** The header: opening its panel, and switching how the panel looks. */

const VIEW_KEY = "collections-view";
type View = "thumbnails" | "list";

const header = document.querySelector<HTMLElement>(".header")!;
const menuButton = header.querySelector<HTMLButtonElement>(".menu-button")!;
const viewButton = header.querySelector<HTMLButtonElement>(".view-button")!;
const viewLabel = header.querySelector<HTMLElement>(".view-label")!;

export function setPanelOpen(open: boolean) {
  header.toggleAttribute("data-open", open);
  menuButton.setAttribute("aria-expanded", String(open));
  menuButton.setAttribute(
    "aria-label",
    open ? "Close collections" : "Show collections",
  );
  // Keeps focus and scrolling inside the panel while it covers the page.
  document.querySelector("main")!.inert = open;
  document.documentElement.classList.toggle("panel-open", open);
}

/** Marks the menu link to the page being shown. */
export function markCurrentPage() {
  for (const link of header.querySelectorAll("a")) {
    if (link.pathname === location.pathname) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  }
}

function setView(view: View) {
  header.dataset.view = view;
  // The button names the view it switches to.
  viewLabel.textContent = view === "list" ? "Thumbnails" : "List";
}

menuButton.addEventListener("click", () => {
  setPanelOpen(!header.hasAttribute("data-open"));
});
viewButton.addEventListener("click", () => {
  const view = header.dataset.view === "list" ? "thumbnails" : "list";
  setView(view);
  localStorage.setItem(VIEW_KEY, view);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && header.hasAttribute("data-open")) {
    setPanelOpen(false);
    menuButton.focus();
  }
});

if (localStorage.getItem(VIEW_KEY) === "list") setView("list");
markCurrentPage();
