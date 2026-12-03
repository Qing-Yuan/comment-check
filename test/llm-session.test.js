import { test } from "node:test";
import assert from "node:assert/strict";

// Set before importing: llm.js reads LLM_BASE_URL at load time. The call must reject before any network use.
process.env.OPENCODE_API_KEY = "test";
process.env.LLM_BASE_URL = "http://127.0.0.1:1";

test("chat() rejects when no session id is given", async () => {
  const { chat } = await import("../src/llm.js");
  await assert.rejects(() => chat({ messages: [{ role: "user", content: "hi" }] }), /session/);
});
