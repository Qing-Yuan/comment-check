import { test } from "node:test";
import assert from "node:assert/strict";
import { messageOf } from "../src/llm.js";

test("a normal response returns the message", () => {
  const message = { role: "assistant", content: "hi" };
  assert.deepEqual(messageOf({ choices: [{ message }] }), message);
});

test("a 200 with an error object throws with the error text", () => {
  assert.throws(() => messageOf({ error: { message: "x" } }), /no message: x/);
});

test("a string error is used as the reason", () => {
  assert.throws(() => messageOf({ error: "rate limited" }), /rate limited/);
});

test("empty choices throws 'empty choices'", () => {
  assert.throws(() => messageOf({ choices: [] }), /empty choices/);
});

test("null or undefined data throws", () => {
  assert.throws(() => messageOf(null), /LLM response had no message/);
  assert.throws(() => messageOf(undefined), /LLM response had no message/);
});

test("a very long reason is truncated", () => {
  assert.throws(
    () => messageOf({ error: { message: "y".repeat(1000) } }),
    (e) => e.message.length < 260,
  );
});
