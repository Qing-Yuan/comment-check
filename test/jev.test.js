// The Jev engine talks to a stand-in for OpenCode Go's System One endpoint (and, for the hybrid, its chat endpoint).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

let server;
let seen = [];
let jevMode = "ok"; // "ok" | "fail" | "mixed"

const choice = (probabilities) => {
  const [pick] = Object.entries(probabilities).sort((a, b) => b[1] - a[1])[0];
  return { type: "choice", choice: pick, confidence: probabilities[pick], probabilities };
};

before(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      const json = JSON.parse(body);
      if (req.url.startsWith("/systemone")) {
        seen.push({ auth: req.headers.authorization, agent: req.headers["user-agent"], session: req.headers["x-opencode-session"], body: json });
        if (jevMode === "fail") { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: "bad request" } })); }
        // Two of the garden comments ("Too vague ...", "break this down ...") come back "not addressed", the rest "addressed".
        const unchanged = /vague|break/i.test(json.state.reviewer_comment);
        const probabilities = unchanged ? { addressed: 0.02, partial: 0.03, not_addressed: 0.95, needs_discussion: 0 } : { addressed: 0.9, partial: 0.08, not_addressed: 0.02, needs_discussion: 0 };
        return res.end(JSON.stringify({
          model: "jev-1.14",
          answers: { status: choice(probabilities), responds: { type: "noul", noul: unchanged ? 0.1 : 0.9 }, consistent: { type: "noul", noul: 0.9 } },
          usage: { input_tokens: 400, output_tokens: 40 },
        }));
      }
      // chat/completions, for the hybrid: the agent submits a verdict at once
      const id = /Check comment (\S+)/.exec(json.messages.find((m) => m.role === "user").content)[1];
      const verdict = { status: process.env.AGENT_SAYS ?? "not_addressed", evidence: process.env.AGENT_SAYS === "addressed" ? "volunteer coordinator" : "", reason: "Agent reason.", suggestion: "Add the missing detail.", paragraph_index: 0, edit_find: "", edit_replace: "Added wording." };
      res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "submit_verdict", arguments: JSON.stringify({ comment_id: id, ...verdict }) } }] } }] }));
    });
  });
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://localhost:${server.address().port}`;
  process.env.JEV_BASE_URL = `${base}/systemone`;
  process.env.LLM_BASE_URL = base;
  process.env.OPENCODE_API_KEY = "test-key";
  process.env.LLM_RETRY_DELAY_MS = "1";
  delete process.env.COMMENT_CHECK_OFFLINE;
});
after(() => server.close());

const garden = async () => {
  const dir = new URL("../evals/cases/garden/", import.meta.url);
  return [await readFile(new URL("old.docx", dir)), await readFile(new URL("new.docx", dir))];
};

test("jev: one request per comment with a choice and two yes/no questions, no session header needed", async () => {
  process.env.COMMENT_CHECK_ENGINE = "jev";
  jevMode = "ok";
  seen = [];
  const { check } = await import("../src/engine.js");
  const [oldDocx, newDocx] = await garden();
  const result = await check(oldDocx, newDocx);
  assert.equal(result.mode, "jev");
  assert.equal(result.verdicts.length, result.comments.length);
  assert.equal(seen.length, result.comments.length);
  for (const r of seen) {
    assert.equal(r.auth, "Bearer test-key");
    assert.match(r.agent, /^comment-check\//);
    assert.equal(r.body.model, "jev-1.14");
    assert.deepEqual(Object.keys(r.body.questions), ["status", "responds", "consistent"]);
    assert.equal(r.body.questions.status.type, "choice");
    assert.deepEqual(Object.keys(r.body.questions.status.criteria), ["addressed", "partial", "not_addressed", "needs_discussion"]);
    assert.equal(r.body.questions.responds.type, "noul");
    assert.ok(r.body.state.reviewer_comment);
  }
  for (const v of result.verdicts) {
    assert.ok(["addressed", "partial", "not_addressed", "needs_discussion"].includes(v.status));
    assert.equal(v.evidence, "");
    assert.equal(v.edit, null);
    assert.match(v.reason, /^Jev: /);
    assert.equal("confidence" in v, false, "the Verdict shape has no confidence field");
    assert.ok(!v.unjudged);
  }
});

test("jev: a failing API marks comments unjudged instead of throwing", async () => {
  process.env.COMMENT_CHECK_ENGINE = "jev";
  jevMode = "fail";
  const { check } = await import("../src/engine.js");
  const [oldDocx, newDocx] = await garden();
  const result = await check(oldDocx, newDocx);
  assert.ok(result.verdicts.every((v) => v.unjudged));
  assert.match(result.verdicts[0].reason, /bad request/);
});

test("jev-hybrid: the agent writes the text for comments Jev says are not addressed", async () => {
  process.env.COMMENT_CHECK_ENGINE = "jev-hybrid";
  process.env.AGENT_SAYS = "not_addressed";
  jevMode = "ok";
  const { check } = await import("../src/engine.js");
  const [oldDocx, newDocx] = await garden();
  const result = await check(oldDocx, newDocx);
  assert.equal(result.mode, "jev-hybrid");
  const open = result.verdicts.filter((v) => v.status !== "addressed");
  const done = result.verdicts.filter((v) => v.status === "addressed");
  assert.ok(open.length > 0 && done.length > 0, "the fake Jev should split the comments");
  for (const v of open) assert.ok(v.suggestion && v.edit, "text from the agent");
  for (const v of open) assert.match(v.reason, /^Agent reason\.\nJev: /, "Jev's line is on its own line after the explanation");
  for (const v of done) assert.match(v.reason, /^Jev: /); // addressed comments never reach the agent
});

test("jev-hybrid: when the agent finds it addressed, the comment needs discussion", async () => {
  process.env.COMMENT_CHECK_ENGINE = "jev-hybrid";
  process.env.AGENT_SAYS = "addressed";
  jevMode = "ok";
  const { check } = await import("../src/engine.js");
  const [oldDocx, newDocx] = await garden();
  const result = await check(oldDocx, newDocx);
  const disagree = result.verdicts.filter((v) => /disagree/.test(v.reason));
  assert.equal(disagree.length, 2, "the two comments Jev called not addressed");
  assert.ok(disagree.every((v) => v.status === "needs_discussion"));
});

test("jev without a key is refused with a clear message", async () => {
  process.env.COMMENT_CHECK_ENGINE = "jev";
  const key = process.env.OPENCODE_API_KEY;
  delete process.env.OPENCODE_API_KEY;
  const { check } = await import("../src/engine.js");
  const [oldDocx, newDocx] = await garden();
  await assert.rejects(() => check(oldDocx, newDocx), /needs OPENCODE_API_KEY/);
  process.env.OPENCODE_API_KEY = key;
});
