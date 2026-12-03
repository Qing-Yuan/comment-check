// Every call of ONE comment's agent loop must share the same x-opencode-session id, and different comments
// must get different ids. The stand-in server runs a three-round conversation per comment
// (get_comment, get_section, submit_verdict), so a session id generated per round would show up here.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

let server;
const byComment = new Map(); // comment id -> session ids of its requests, in order

const toolCall = (name, args) => ({
  choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: `call_${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] } }],
});

before(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const { messages } = JSON.parse(body);
      const id = /Check comment (\S+)/.exec(messages.find((m) => m.role === "user").content)[1];
      if (!byComment.has(id)) byComment.set(id, []);
      byComment.get(id).push(req.headers["x-opencode-session"]);

      const toolMessages = messages.filter((m) => m.role === "tool").length;
      let reply;
      if (toolMessages === 0) reply = toolCall("get_comment", { comment_id: id });
      else if (toolMessages === 1) reply = toolCall("get_section", { version: "new", paragraph_index: 0 });
      else
        reply = toolCall("submit_verdict", {
          status: "not_addressed",
          evidence: "",
          reason: "Nothing changed.",
          suggestion: "Respond to it.",
          paragraph_index: 0,
          edit_find: "",
          edit_replace: "",
        });
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(reply));
    });
  });
  await new Promise((resolve) => server.listen(0, resolve));
  process.env.LLM_BASE_URL = `http://localhost:${server.address().port}`;
  process.env.OPENCODE_API_KEY = "test-key";
  delete process.env.COMMENT_CHECK_OFFLINE;
});
after(() => server.close());

test("all rounds of one comment share one session id; each comment has its own", async () => {
  const { check } = await import("../src/engine.js");
  const dir = new URL("../evals/cases/garden/", import.meta.url);
  const result = await check(await readFile(new URL("old.docx", dir)), await readFile(new URL("new.docx", dir)));

  assert.equal(result.mode, "agent");
  assert.ok(result.comments.length > 1, "the case needs several comments to compare their sessions");
  assert.equal(result.verdicts.length, result.comments.length);
  assert.ok(result.verdicts.every((v) => !v.unjudged), "no comment should come back unjudged");
  assert.deepEqual([...byComment.keys()].sort(), result.comments.map((c) => String(c.id)).sort(), "every comment had a conversation");

  for (const [id, sessions] of byComment) {
    assert.equal(sessions.length, 3, `comment ${id}: three rounds`);
    assert.ok(sessions[0], `comment ${id}: session id present`);
    assert.equal(new Set(sessions).size, 1, `comment ${id}: the same session id in every round`);
  }
  const ids = [...byComment.values()].map((s) => s[0]);
  assert.equal(new Set(ids).size, result.comments.length, "one distinct session id per comment");
});
