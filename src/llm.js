// Minimal client for OpenCode Go (OpenAI-compatible chat/completions).
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const BASE_URL = process.env.LLM_BASE_URL ?? "https://opencode.ai/inference/go/openai/v1";
const DEFAULT_MODEL = process.env.LLM_MODEL ?? "deepseek-v4.1-flash";

// OpenCode Go asks clients to identify themselves with their own user agent and to send a stable session id
// for each conversation (it routes on it and uses it for prompt caching). A request without the session id
// is refused with 400 MissingSessionID.
const USER_AGENT = `comment-check/${version}`;

/**
 * @param {object} args
 * @param {string} args.session  one id per conversation: every call of one comment's agent loop shares it
 */
export async function chat({ messages, tools, session, model = DEFAULT_MODEL }) {
  const key = process.env.OPENCODE_API_KEY;
  if (!key) throw new Error("OPENCODE_API_KEY is not set. Copy .env.example to .env and add the key.");
  if (!session) throw new Error("chat() needs a session id (one per conversation): OpenCode Go refuses requests without x-opencode-session.");

  const res = await fetchWithRetry(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
      "User-Agent": USER_AGENT,
      "x-opencode-session": session,
    },
    body: JSON.stringify({ model, messages, ...(tools ? { tools } : {}) }),
  });
  // fetchWithRetry has already thrown a short, readable error for any non-OK response.
  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error("LLM response was not valid JSON");
  }
  return { message: messageOf(data), usage: data.usage };
}

// Jev (TypeSafe's System One model, served by OpenCode Go): typed questions about a state, answered with typed values
// and probabilities instead of text. Decision requests do not need a session id. The base URL is the Go endpoint
// (plain Console keys use https://opencode.ai/inference/systemone/v1/systemone).
const JEV_URL = process.env.JEV_BASE_URL ?? "https://opencode.ai/inference/go/systemone/v1/systemone";
const JEV_MODEL = process.env.JEV_MODEL ?? "jev-1.14";

/**
 * @param {{ state: unknown, questions: Record<string, object>, model?: string }} args
 * @returns {Promise<{ answers: Record<string, any>, usage: any }>} answers by question id
 */
export async function systemOne({ state, questions, model = JEV_MODEL }) {
  const key = process.env.OPENCODE_API_KEY;
  if (!key) throw new Error("OPENCODE_API_KEY is not set. Copy .env.example to .env and add the key.");
  const res = await fetchWithRetry(JEV_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, "User-Agent": USER_AGENT },
    body: JSON.stringify({ model, state, questions }),
  });
  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error("Jev response was not valid JSON");
  }
  if (!data?.answers) throw new Error(`Jev response had no answers: ${String(data?.error?.message ?? data?.error ?? "empty").slice(0, 200)}`);
  return { answers: data.answers, usage: data.usage };
}

/** Pull the assistant message out of a chat/completions body, or throw a clear error if there isn't one. */
export function messageOf(data) {
  const message = data?.choices?.[0]?.message;
  if (message) return message;
  const err = data?.error;
  let reason = "empty choices";
  if (typeof err === "string" && err) reason = err;
  else if (typeof err?.message === "string" && err.message) reason = err.message;
  throw new Error(`LLM response had no message: ${reason.slice(0, 200)}`);
}

// ---- Retry and error shaping -------------------------------------------------------------------------------
// OpenCode Go has 5-hour and weekly usage limits, so 429 is expected. Transient failures are retried a couple
// of times with backoff; everything else fails fast with a short message (the raw API body never reaches the UI).
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_EXTRA_ATTEMPTS = 2;
const MAX_WAIT_MS = 10_000;

// LLM_RETRY_DELAY_MS overrides the base delay (default 1000 ms, doubling each retry) so tests can run fast.
// Read at call time so a test can set it after import.
function retryBaseMs() {
  const n = Number(process.env.LLM_RETRY_DELAY_MS);
  return process.env.LLM_RETRY_DELAY_MS && Number.isFinite(n) && n >= 0 ? n : 1000;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Wait before retry number `retry` (1, 2, ...): Retry-After (seconds) if the server sent one, else exponential
// backoff plus a little jitter. Never longer than MAX_WAIT_MS.
function retryDelayMs(retry, res) {
  const base = retryBaseMs();
  const backoff = Math.min(MAX_WAIT_MS, base * 2 ** (retry - 1) + Math.random() * base * 0.25);
  const header = res?.headers.get("retry-after")?.trim();
  const seconds = header ? Number(header) : NaN;
  if (!Number.isFinite(seconds) || seconds < 0) return backoff;
  // With the test override in force, never wait longer than the backoff would.
  const cap = process.env.LLM_RETRY_DELAY_MS ? backoff : MAX_WAIT_MS;
  return Math.min(cap, seconds * 1000);
}

// The API's own error.message when the body is JSON with one, else the first ~200 characters of the text.
function shortReason(bodyText) {
  const text = String(bodyText ?? "").trim();
  try {
    const msg = JSON.parse(text)?.error?.message;
    if (typeof msg === "string" && msg.trim()) return msg.trim().slice(0, 200);
  } catch {}
  return text.replace(/\s+/g, " ").slice(0, 200) || "no details";
}

function failureMessage(status, bodyText) {
  if (status === 429) return `LLM request failed (429): usage limit or rate limit reached; try again later.`;
  if (status === 401 || status === 403) {
    return `LLM request failed (${status}): the API key was rejected; check OPENCODE_API_KEY.`;
  }
  return `LLM request failed (${status}): ${shortReason(bodyText)}`;
}

// fetch with retries. Resolves with an OK response, otherwise throws a short Error. Each attempt gets its own
// 60 s timeout; network errors and timeouts count as transient.
async function fetchWithRetry(url, init) {
  for (let attempt = 0; ; attempt++) {
    const last = attempt >= MAX_EXTRA_ATTEMPTS;
    let res;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
    } catch (err) {
      if (last) {
        const why = err?.name === "TimeoutError" ? "timed out" : (err?.cause?.code ?? err?.message ?? "network error");
        throw new Error(`LLM request failed: ${why}`);
      }
      await sleep(retryDelayMs(attempt + 1, null));
      continue;
    }
    if (res.ok) return res;
    const body = await res.text().catch(() => "");
    if (last || !RETRY_STATUSES.has(res.status)) throw new Error(failureMessage(res.status, body));
    await sleep(retryDelayMs(attempt + 1, res));
  }
}
