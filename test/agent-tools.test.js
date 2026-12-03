import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readDocx } from "../src/docx.js";
import { runTool } from "../src/agent.js";

const newDoc = await readDocx(await readFile(new URL("../evals/cases/garden/new.docx", import.meta.url)));
const docs = { oldDoc: newDoc, newDoc };
const lines = (radius) => {
  const args = { version: "new", paragraph_index: 3 };
  if (radius !== undefined) args.radius = radius;
  return runTool("get_section", args, docs).split("\n");
};

test("get_section falls back to radius 1 for invalid radius values", () => {
  assert.ok(newDoc.paragraphs.length > 8);
  for (const bad of ["two", -3, 2.5, undefined, null]) assert.equal(lines(bad).length, 3, `radius ${String(bad)}`);
});

test("get_section caps a huge radius and honours radius 0", () => {
  assert.ok(lines(100).length <= 11);
  assert.equal(lines(0).length, 1);
});
