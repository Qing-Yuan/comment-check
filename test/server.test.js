import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { app } from "../src/server.js";

let server;
let base;
before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

test("an allowed package file is served", async () => {
  const res = await fetch(`${base}/vendor/npm/@tiptap/core/package.json`);
  assert.equal(res.status, 200);
});

test("a package that is not in the import map is not served", async () => {
  assert.equal((await fetch(`${base}/vendor/npm/express/package.json`)).status, 404);
});

for (const path of [
  "/vendor/npm/@tiptap/core/../../../express/package.json",
  "/vendor/npm/@tiptap/core/%2e%2e/%2e%2e/%2e%2e/express/package.json",
  "/vendor/npm/@tiptap/core/..%5c..%5c..%5cexpress/package.json",
]) {
  test(`path traversal is refused: ${path}`, async () => {
    const res = await fetch(`${base}${path}`);
    assert.equal(res.status, 404);
  });
}

test("the download endpoint rejects a missing document", async () => {
  const res = await fetch(`${base}/api/docx`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(res.status, 400);
});
