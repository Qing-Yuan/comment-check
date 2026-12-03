import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (name) => readFileSync(new URL(`../public/${name}`, import.meta.url), "utf8");

// Runs public/theme.js in a stand-in browser. `store` is localStorage's contents, `systemDark` the system setting.
function browser({ store = {}, systemDark = false, blockedStorage = false } = {}) {
  const listeners = {};
  const media = { matches: systemDark, handlers: [], addEventListener: (_, h) => media.handlers.push(h) };
  const button = { attrs: {}, title: "", listeners: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(type, h) { this.listeners[type] = h; } };
  const icon = { href: "/favicon.svg" };
  const classes = new Set();
  const root = { dataset: {}, classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } };
  const sandbox = {
    document: {
      documentElement: root,
      querySelectorAll: (sel) => (sel === "[data-theme-toggle]" ? [button] : []),
      querySelector: (sel) => (sel === 'link[rel="icon"]' ? icon : null),
    },
    matchMedia: () => media,
    localStorage: blockedStorage
      ? { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } }
      : { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    addEventListener: (type, h) => (listeners[type] ??= []).push(h),
    requestAnimationFrame: (f) => f(),
  };
  vm.runInNewContext(read("theme.js"), sandbox);
  const fire = (type, event = {}) => (listeners[type] ?? []).forEach((h) => h(event));
  fire("DOMContentLoaded");
  return {
    root, button, icon, media, store, classes, fire,
    click: () => button.listeners.click(),
    system(dark) { media.matches = dark; media.handlers.forEach((h) => h()); },
  };
}

test("with nothing saved the page follows the system", () => {
  assert.equal(browser({ systemDark: false }).root.dataset.theme, "light");
  const page = browser({ systemDark: true });
  assert.equal(page.root.dataset.theme, "dark");
  page.system(false);
  assert.equal(page.root.dataset.theme, "light");
});

test("an explicit choice is saved even when it matches the system's theme", () => {
  const page = browser({ systemDark: false });
  page.click(); // light -> dark
  assert.equal(page.store.theme, "dark");
  page.click(); // dark -> light, which is also what the system says right now
  assert.equal(page.store.theme, "light");
  assert.equal(page.root.dataset.theme, "light");
});

test("a saved choice is not overridden when the system changes later", () => {
  const page = browser({ systemDark: false });
  page.click();
  page.click(); // explicitly light on a light system
  page.system(true); // sunset
  assert.equal(page.root.dataset.theme, "light");
});

test("the toggle label says what the button will do", () => {
  const page = browser({ systemDark: false });
  assert.equal(page.button.attrs["aria-label"], "Switch to dark mode");
  page.click();
  assert.equal(page.button.attrs["aria-label"], "Switch to light mode");
});

test("a choice made in another tab is picked up", () => {
  const page = browser({ systemDark: false });
  page.store.theme = "dark";
  page.fire("storage", { key: "theme" });
  assert.equal(page.root.dataset.theme, "dark");
  page.fire("storage", { key: "other" });
  assert.equal(page.root.dataset.theme, "dark");
});

test("the tab icon follows a saved choice, and is left alone otherwise", () => {
  const untouched = browser({ systemDark: true });
  assert.equal(untouched.icon.href, "/favicon.svg");
  const page = browser({ systemDark: true, store: { theme: "light" } });
  assert.equal(page.icon.href, "/favicon-light.svg");
  page.click();
  assert.equal(page.icon.href, "/favicon-dark.svg");
});

test("printing always uses the light theme, then returns", () => {
  const page = browser({ systemDark: true });
  page.fire("beforeprint");
  assert.equal(page.root.dataset.theme, "light");
  page.fire("afterprint");
  assert.equal(page.root.dataset.theme, "dark");
});

test("blocked storage does not break the toggle", () => {
  const page = browser({ systemDark: false, blockedStorage: true });
  page.click();
  assert.equal(page.root.dataset.theme, "dark");
});

test("the switch class is removed again after the change", () => {
  const page = browser();
  page.click();
  assert.equal(page.classes.has("theme-switching"), false);
});

// theme.css has the dark values twice: for data-theme="dark" (set by theme.js) and as the fallback when the
// script does not run. They must be the same.
test("theme.css: the dark values and the no-script fallback are identical", () => {
  const css = read("theme.css");
  const body = (selector) => {
    const m = css.match(new RegExp(`${selector} \\{([^}]*)\\}`));
    assert.ok(m, `block for ${selector} not found`);
    return m[1].split("\n").map((l) => l.trim()).filter(Boolean);
  };
  const explicit = body(String.raw`:root\[data-theme="dark"\]`);
  const fallback = body(String.raw`:root:not\(\[data-theme\]\)`);
  assert.ok(explicit.length > 20, "expected the full token list");
  assert.deepEqual(fallback, explicit);
});

test("both pages load theme.js and theme.css and use the shared logo", () => {
  for (const page of ["index.html", "landing.html"]) {
    const html = read(page);
    assert.match(html, /<script src="\/theme\.js"><\/script>/, page);
    assert.match(html, /<link rel="stylesheet" href="\/theme\.css" \/>/, page);
    assert.doesNotMatch(html, /logo-light|logo-dark/, `${page} should not carry two logo images`);
  }
});
