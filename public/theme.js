// Light or dark: the reader's saved choice, otherwise the system's. Loaded in <head> without defer, so
// data-theme is set before the first paint and the page never flashes the wrong colours.
// Any button with data-theme-toggle switches between the two. The choice is always remembered (and shared with
// other open tabs), even when it matches the system's theme at that moment, so a later change of the system
// setting does not override it. Until a choice is saved the page follows the system.
// The tab icon follows the same choice: with none saved, favicon.svg follows the system by itself.
(() => {
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  const read = () => {
    try {
      return localStorage.getItem("theme");
    } catch {
      return null;
    }
  };
  let saved = read();
  const current = () => (saved === "light" || saved === "dark" ? saved : system.matches ? "dark" : "light");

  // Switch all at once: without this, colour transitions leave parts of the page in the old theme for a moment.
  function apply({ instant = true } = {}) {
    if (instant) root.classList.add("theme-switching");
    const theme = current();
    root.dataset.theme = theme;
    for (const button of document.querySelectorAll("[data-theme-toggle]")) {
      const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
      button.setAttribute("aria-label", label);
      button.title = label;
    }
    // A saved choice may differ from the system's, which the tab icon alone can't know: point it at that theme's file.
    const icon = document.querySelector('link[rel="icon"]');
    if (icon && (saved === "light" || saved === "dark")) icon.href = `/favicon-${saved}.svg`;
    if (instant) requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("theme-switching")));
  }

  function choose(theme) {
    saved = theme;
    try {
      localStorage.setItem("theme", theme);
    } catch {}
    apply();
  }

  apply({ instant: false });
  addEventListener("DOMContentLoaded", () => {
    for (const button of document.querySelectorAll("[data-theme-toggle]")) {
      button.addEventListener("click", () => choose(current() === "dark" ? "light" : "dark"));
    }
    apply({ instant: false });
  });
  // Another tab changed the choice.
  addEventListener("storage", (event) => {
    if (event.key !== "theme" && event.key !== null) return;
    saved = read();
    apply();
  });
  // Paper is white and browsers don't print backgrounds: always print the light theme.
  addEventListener("beforeprint", () => { root.dataset.theme = "light"; });
  addEventListener("afterprint", () => apply({ instant: false }));
  // The system's setting changed (for example at sunset). Older Safari only has addListener.
  if (system.addEventListener) system.addEventListener("change", () => apply());
  else system.addListener?.(() => apply());
})();
