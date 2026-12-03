// Light or dark: the reader's saved choice, otherwise the system's. Loaded in <head> without defer, so
// data-theme is set before the first paint and the page never flashes the wrong colours.
// Any button with data-theme-toggle switches between the two. A choice that differs from the system's is
// remembered (and shared with other open tabs); choosing the system's own theme goes back to following it.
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
    if (instant) requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("theme-switching")));
  }

  function choose(theme) {
    const systemTheme = system.matches ? "dark" : "light";
    saved = theme === systemTheme ? null : theme;
    try {
      if (saved) localStorage.setItem("theme", saved);
      else localStorage.removeItem("theme");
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
