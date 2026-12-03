import { test } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { writeDocx } from "../src/writer.js";

const mark = (cid) => ({ type: "docComment", attrs: { cid } });
const text = (t, ...cids) => ({ type: "text", text: t, ...(cids.length ? { marks: cids.map(mark) } : {}) });
const para = (...content) => ({ type: "paragraph", content });
const comment = (id, extra = {}) => ({ id, author: "Reviewer", date: "2024-01-01T00:00:00Z", text: `Comment ${id}`, replyText: `Reply ${id}`, ...extra });

async function parts(doc, comments) {
  const zip = await JSZip.loadAsync(await writeDocx(doc, comments));
  const document = await zip.file("word/document.xml").async("string");
  const commentsXml = await zip.file("word/comments.xml")?.async("string");
  const count = (xml, tag) => (xml?.match(new RegExp(`<w:${tag}\\b`, "g")) ?? []).length;
  return { document, commentsXml, count };
}

test("each comment gets one range, even across paragraphs", async () => {
  const doc = { type: "doc", content: [para(text("one", "a")), para(text("two", "a"), text(" gap"), text("three", "a"))] };
  const { document, count } = await parts(doc, [comment("a")]);
  assert.equal(count(document, "commentRangeStart"), 2); // reviewer + comment-check reply
  assert.equal(count(document, "commentRangeEnd"), 2);
});

test("a comment on text inside a code block is anchored there", async () => {
  const doc = { type: "doc", content: [para(text("intro")), { type: "codeBlock", content: [text("line1\nline2", "a")] }] };
  const { commentsXml, document, count } = await parts(doc, [comment("a")]);
  assert.equal(count(document, "commentRangeStart"), 2);
  assert.doesNotMatch(commentsXml, /no longer in the document/);
});

test("a comment whose text is gone is kept, with a note", async () => {
  const doc = { type: "doc", content: [para(text("nothing marked"))] };
  const { commentsXml, count } = await parts(doc, [comment("a")]);
  assert.equal(count(commentsXml, "comment"), 2);
  assert.match(commentsXml, /no longer in the document/);
});

test("anchored and lost comments are told apart in one document", async () => {
  const doc = { type: "doc", content: [para(text("kept", "a"))] };
  const { commentsXml } = await parts(doc, [comment("a"), comment("b")]);
  assert.equal(commentsXml.match(/no longer in the document/g).length, 1); // only b's reply
});

test("the author's reply becomes a third Word comment", async () => {
  const doc = { type: "doc", content: [para(text("x", "a"))] };
  const { commentsXml, count } = await parts(doc, [comment("a", { authorReply: "Because." })]);
  assert.equal(count(commentsXml, "comment"), 3);
  assert.match(commentsXml, /Because\./);
});
