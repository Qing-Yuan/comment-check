// Light or dark: the reader's saved choice, otherwise the system's. Loaded in <head> without defer, so
// data-theme is set before the first paint and the page never flashes the wrong colours.
// Any button with data-theme-toggle switches between the two and remembers the choice.
(() => {
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  let saved = null;
  try {
    saved = localStorage.getItem("theme");
  } catch {}
  const current = () => (saved === "light" || saved === "dark" ? saved : system.matches ? "dark" : "light");

  function apply() {
    const theme = current();
    root.dataset.theme = theme;
    for (const button of document.querySelectorAll("[data-theme-toggle]")) {
      const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
      button.setAttribute("aria-label", label);
      button.title = label;
    }
  }

  apply();
  system.addEventListener("change", apply);
  addEventListener("DOMContentLoaded", () => {
    for (const button of document.querySelectorAll("[data-theme-toggle]")) {
      button.addEventListener("click", () => {
        saved = current() === "dark" ? "light" : "dark";
        try {
          localStorage.setItem("theme", saved);
        } catch {}
        apply();
      });
    }
    apply();
  });
})();
