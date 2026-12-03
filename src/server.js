import express from "express";
import multer from "multer";
import { fileURLToPath } from "node:url";
import { check } from "./engine.js";
import { readFile } from "node:fs/promises";
import mammoth from "mammoth";
import { writeDocx } from "./writer.js";

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

const publicDir = fileURLToPath(new URL("../public", import.meta.url));
const importMap = JSON.parse(await readFile(new URL("./importmap.json", import.meta.url), "utf8"));

// The editor's ES modules are served straight from node_modules, only for the packages in the import map.
const vendored = new Set(Object.values(importMap.imports).map((u) => u.match(/^\/vendor\/npm\/((?:@[^/]+\/)?[^/]+)\//)[1]));
const nodeModules = fileURLToPath(new URL("../node_modules", import.meta.url));
const serveModules = express.static(nodeModules, { extensions: ["js", "mjs"] });
app.use("/vendor/npm", (req, res, next) => {
  // "..", even encoded or with backslashes, would step out of the allowed package into the rest of node_modules.
  let path;
  try {
    path = decodeURIComponent(req.path);
  } catch {
    return next();
  }
  if (path.split(/[\\/]/).includes("..")) return next();
  const name = req.path.match(/^\/((?:@[^/]+\/)?[^/]+)\//)?.[1];
  return name && vendored.has(name) ? serveModules(req, res, next) : next();
});

// The landing page is the front door; the app itself lives at /app.
app.get("/", (req, res) => res.sendFile(`${publicDir}/landing.html`));
// index.html (the app) gets the import map inserted where it says <!--IMPORTMAP-->.
app.get(["/app", "/index.html"], async (req, res) => {
  const html = await readFile(`${publicDir}/index.html`, "utf8");
  res.type("html").send(html.replace("<!--IMPORTMAP-->", `<script type="importmap">${JSON.stringify(importMap)}</script>`));
});
// The code checks also run in the browser, live while the author types: the same file, served as-is.
app.get("/checks.js", (req, res) => res.type("js").sendFile(fileURLToPath(new URL("./checks.js", import.meta.url))));
app.use(express.static(publicDir));

app.post(
  "/api/check",
  upload.fields([
    { name: "old", maxCount: 1 },
    { name: "new", maxCount: 1 },
  ]),
  async (req, res) => {
    const oldFile = req.files?.old?.[0];
    const newFile = req.files?.new?.[0];
    if (!oldFile || !newFile) {
      return res.status(400).json({ error: "Upload both the old (commented) and the new .docx." });
    }
    try {
      // The author's justifications per comment id (a JSON text field); ignore anything that is not a string.
      let replies = {};
      try {
        const sent = JSON.parse(req.body?.replies ?? "{}");
        replies = Object.fromEntries(Object.entries(sent).filter(([, text]) => typeof text === "string" && text.trim()));
      } catch {}
      // The editor shows both versions as HTML (formatting kept). Skipped on re-checks of editor output.
      const toHtml = async (file) => (req.query.html === "0" ? "" : (await mammoth.convertToHtml({ buffer: file.buffer })).value);
      const [result, html, oldHtml] = await Promise.all([check(oldFile.buffer, newFile.buffer, { replies }), toHtml(newFile), toHtml(oldFile)]);
      res.json({ ...result, html, oldHtml });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: err.message });
    }
  },
);

// Body: { doc, comments } where doc is the editor's JSON and comments are the open comments to attach.
// Returns the document as a .docx with those comments (and comment-check's replies) as Word comments.
app.post("/api/docx", express.json({ limit: "20mb" }), async (req, res) => {
  try {
    const { doc, comments = [] } = req.body ?? {};
    if (doc?.type !== "doc") return res.status(400).json({ error: "Missing editor document." });
    const out = await writeDocx(doc, comments);
    res.type("application/vnd.openxmlformats-officedocument.wordprocessingml.document").send(out);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

export { app };

// Listen only when started directly (npm run dev/start), so tests can import the app and listen on their own port.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = process.env.PORT ?? 3000;
  app.listen(port, () => console.log(`comment-check running at http://localhost:${port}`));
}
