// Minimal client for OpenCode Go (OpenAI-compatible chat/completions).
const BASE_URL = process.env.LLM_BASE_URL ?? "https://opencode.ai/zen/go/v1";
const DEFAULT_MODEL = process.env.LLM_MODEL ?? "deepseek-v4.1-flash";

export async function chat({ messages, tools, model = DEFAULT_MODEL }) {
  const key = process.env.OPENCODE_API_KEY;
  if (!key) throw new Error("OPENCODE_API_KEY is not set. Copy .env.example to .env and add the key.");

  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages, ...(tools ? { tools } : {}) }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`LLM request failed (${res.status}): ${await res.text()}`);
  const data = await res.json();
  return { message: data.choices[0].message, usage: data.usage };
}
