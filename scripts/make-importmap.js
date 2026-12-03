// Regenerates src/importmap.json: maps every bare import used by the editor packages (TipTap and
// ProseMirror) to a file under /vendor/npm/, so the browser can load them straight from
// node_modules with no bundler. Run after changing the editor dependencies: npm run importmap
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../node_modules", import.meta.url));
const out = fileURLToPath(new URL("../src/importmap.json", import.meta.url));
const entries = ["@tiptap/core", "@tiptap/starter-kit", "@tiptap/extension-table", "@tiptap/pm/state", "@tiptap/pm/view", "@tiptap/pm/model", "@tiptap/pm/transform", "@tiptap/pm/commands"];

const imports = {}; // bare specifier -> /vendor/npm/... url
const conflicts = []; // the same specifier resolving to two files (the map can hold only one)
const scanned = new Set();

const isFile = (f) => fs.existsSync(f) && fs.statSync(f).isFile();
const withExtension = (f) => [f, `${f}.js`, `${f}.mjs`, path.join(f, "index.js")].find(isFile);

// node_modules/<name> as seen from a directory: the nearest one up the tree, else the top level.
function packageDir(fromDir, name) {
  for (let d = fromDir; d.startsWith(root); d = path.dirname(d)) {
    const candidate = path.join(d, "node_modules", name);
    if (isFile(path.join(candidate, "package.json"))) return candidate;
  }
  const top = path.join(root, name);
  return isFile(path.join(top, "package.json")) ? top : null;
}

// First usable target of a package.json "exports" entry, preferring browser then import conditions.
function target(entry) {
  if (typeof entry === "string") return entry;
  if (Array.isArray(entry)) return entry.map(target).find(Boolean) ?? null;
  if (entry && typeof entry === "object") {
    for (const condition of ["browser", "import", "module", "default"]) if (condition in entry) return target(entry[condition]);
  }
  return null;
}

// The file a bare specifier such as "@tiptap/pm/state" resolves to, as the browser should load it.
function resolve(specifier, fromDir) {
  const [, name, rest = ""] = specifier.match(/^(@[^/]+\/[^/]+|[^/@][^/]*)(\/.*)?$/);
  const dir = packageDir(fromDir, name);
  if (!dir) throw new Error(`package ${name} not found`);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const subpath = `.${rest}`;
  let found;
  if (pkg.exports) {
    const table = typeof pkg.exports === "object" && Object.keys(pkg.exports).some((k) => k.startsWith(".")) ? pkg.exports : { ".": pkg.exports };
    found = target(table[subpath]);
    if (!found) {
      for (const [pattern, entry] of Object.entries(table)) {
        const match = pattern.includes("*") && subpath.match(new RegExp(`^${pattern.replace(".", "\\.").replace("*", "(.*)")}$`));
        if (match) { found = target(entry)?.replace("*", match[1]); break; }
      }
    }
  } else found = subpath === "." ? (pkg.module ?? pkg.main ?? "index.js") : subpath;
  if (!found) throw new Error(`no export for ${specifier}`);
  return withExtension(path.join(dir, found)) ?? path.join(dir, found);
}

// Follow every import in a file: bare specifiers get a map entry, relative ones are scanned too.
function scan(file) {
  if (scanned.has(file)) return;
  scanned.add(file);
  const source = fs.readFileSync(file, "utf8");
  for (const [, specifier] of source.matchAll(/(?:from|import)\s*\(?\s*["']([@\w.][^\s"']*)["']/g)) {
    if (specifier.startsWith("node:")) continue;
    if (specifier.startsWith(".")) {
      const next = withExtension(path.resolve(path.dirname(file), specifier));
      if (next) scan(next);
    } else {
      try { add(specifier, path.dirname(file)); } catch (err) { console.error(`skip ${specifier} in ${path.relative(root, file)}: ${err.message}`); }
    }
  }
}

function add(specifier, fromDir) {
  const file = resolve(specifier, fromDir);
  const url = `/vendor/npm/${path.relative(root, file).split(path.sep).join("/")}`;
  if (imports[specifier] && imports[specifier] !== url) conflicts.push([specifier, imports[specifier], url]);
  imports[specifier] ??= url;
  scan(file);
}

for (const entry of entries) add(entry, root);
fs.writeFileSync(out, JSON.stringify({ imports }, null, 1));
console.log(`${Object.keys(imports).length} entries; conflicts: ${JSON.stringify(conflicts)}; files: ${scanned.size}`);
