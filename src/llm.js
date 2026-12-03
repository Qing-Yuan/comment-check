// Minimal client for OpenCode Go (OpenAI-compatible chat/completions).
const BASE_URL = process.env.LLM_BASE_URL ?? "https://opencode.ai/zen/go/v1";
const DEFAULT_MODEL = process.env.LLM_MODEL ?? "deepseek-v4.1-flash";

// OpenCode Go asks clients to identify themselves with their own user agent and to send a stable session id
// for each conversation (it routes on it and uses it for prompt caching). A request without the session id
// is refused with 400 MissingSessionID.
const USER_AGENT = "comment-check/0.1";

/**
 * @param {object} args
 * @param {string} args.session  one id per conversation: every call of one comment's agent loop shares it
 */
export async function chat({ messages, tools, session, model = DEFAULT_MODEL }) {
  const key = process.env.OPENCODE_API_KEY;
  if (!key) throw new Error("OPENCODE_API_KEY is not set. Copy .env.example to .env and add the key.");

  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
      "User-Agent": USER_AGENT,
      ...(session ? { "x-opencode-session": session } : {}),
    },
    body: JSON.stringify({ model, messages, ...(tools ? { tools } : {}) }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`LLM request failed (${res.status}): ${await res.text()}`);
  const data = await res.json();
  return { message: data.choices[0].message, usage: data.usage };
}
