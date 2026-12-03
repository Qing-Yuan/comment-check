// chat() retries transient failures (429/5xx) with backoff and turns API errors into short messages.
// A local http server stands in for OpenCode Go; the env is set before llm.js is imported (it reads the base URL once).
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

let server;
let chat;
let requests = 0;
let respond; // (n) => { status, body, headers? } where n is the 1-based request number

before(async () => {
  server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      requests++;
      const { status, body, headers } = respond(requests);
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(typeof body === "string" ? body : JSON.stringify(body));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.LLM_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.OPENCODE_API_KEY = "test";
  process.env.LLM_RETRY_DELAY_MS = "1";
  ({ chat } = await import("../src/llm.js"));
});

after(() => server.close());
beforeEach(() => {
  requests = 0;
});

const OK = { status: 200, body: { choices: [{ message: { role: "assistant", content: "hi" } }], usage: {} } };
const ask = () => chat({ messages: [{ role: "user", content: "hello" }], session: "s1" });

test("a 429 followed by a 200 succeeds after one retry", async () => {
  respond = (n) =>
    n === 1 ? { status: 429, body: { error: { message: "limit" } }, headers: { "retry-after": "1" } } : OK;
  const { message } = await ask();
  assert.equal(message.content, "hi");
  assert.equal(requests, 2);
});

test("a 400 is not retried and its message is short", async () => {
  const long = "x".repeat(2000);
  respond = () => ({ status: 400, body: { error: { message: long } } });
  await assert.rejects(ask, (err) => {
    assert.match(err.message, /^LLM request failed \(400\): /);
    assert.ok(err.message.length < 260, `message too long: ${err.message.length}`);
    return true;
  });
  assert.equal(requests, 1);
});

test("a non-JSON error body is cut short and the API's error.message is preferred", async () => {
  respond = () => ({ status: 400, body: "<html>" + "y".repeat(1000) });
  await assert.rejects(ask, (err) => err.message.length < 260);
  respond = () => ({ status: 400, body: { type: "error", error: { type: "MissingSessionID", message: "session id required" } } });
  await assert.rejects(ask, /\(400\): session id required$/);
});

test("a persistent 503 gives up after three attempts", async () => {
  respond = () => ({ status: 503, body: { error: { message: "overloaded" } } });
  await assert.rejects(ask, /^Error: LLM request failed \(503\): overloaded$/);
  assert.equal(requests, 3);
});

test("a persistent 429 reads as a usage limit and does not leak the body", async () => {
  respond = () => ({ status: 429, body: { error: { message: "secret-detail-from-api" } } });
  await assert.rejects(ask, (err) => {
    assert.match(err.message, /\(429\)/);
    assert.match(err.message, /limit/i);
    assert.match(err.message, /try again later/i);
    assert.doesNotMatch(err.message, /secret-detail/);
    return true;
  });
  assert.equal(requests, 3);
});

test("a 401 says the key was rejected, without retrying or echoing the key", async () => {
  respond = () => ({ status: 401, body: { error: { message: "bad key" } } });
  await assert.rejects(ask, (err) => {
    assert.match(err.message, /\(401\).*OPENCODE_API_KEY/);
    return true;
  });
  assert.equal(requests, 1);
});
