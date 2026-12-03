// The agent talks to a stand-in for OpenCode Go that refuses a request without x-opencode-session (the real
// API answers 400 MissingSessionID) or without our own user agent, then answers with submit_verdict.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

let server;
const seen = [];

before(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      seen.push({ session: req.headers["x-opencode-session"], agent: req.headers["user-agent"], auth: req.headers.authorization });
      res.setHeader("content-type", "application/json");
      if (!req.headers["x-opencode-session"]) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ type: "error", error: { type: "MissingSessionID" } }));
      }
      const { messages } = JSON.parse(body);
      const id = /Check comment (\S+)/.exec(messages.find((m) => m.role === "user").content)[1];
      const verdict = { commentId: id, status: "not_addressed", evidence: "", reason: "Nothing changed.", suggestion: "Respond to it.", paragraphIndex: 0, editFind: "", editReplace: "" };
      res.end(JSON.stringify({
        choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "submit_verdict", arguments: JSON.stringify(verdict) } }] } }],
      }));
    });
  });
  await new Promise((resolve) => server.listen(0, resolve));
  process.env.LLM_BASE_URL = `http://localhost:${server.address().port}`;
  process.env.OPENCODE_API_KEY = "test-key";
  delete process.env.COMMENT_CHECK_OFFLINE;
});
after(() => server.close());

test("every comment is judged, with a session id per comment and our own user agent", async () => {
  const { check } = await import("../src/engine.js");
  const dir = new URL("../evals/cases/garden/", import.meta.url);
  const result = await check(await readFile(new URL("old.docx", dir)), await readFile(new URL("new.docx", dir)));
  assert.equal(result.mode, "agent");
  assert.equal(result.verdicts.length, result.comments.length);
  assert.ok(result.verdicts.every((v) => !v.unjudged), "no comment should come back unjudged");
  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.ok(seen.every((r) => r.session && r.agent === `comment-check/${version}` && r.auth === "Bearer test-key"));
  assert.equal(new Set(seen.map((r) => r.session)).size, result.comments.length, "one session per comment conversation");
});
