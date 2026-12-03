// The judging method, loaded once from skills/comment-check/ so every engine uses the same text.
import { readFile } from "node:fs/promises";

const dir = new URL("../skills/comment-check/", import.meta.url);
export const skillText = (await readFile(new URL("SKILL.md", dir), "utf8")).replace(/^---[\s\S]*?---\s*/, "");
export const rubricText = await readFile(new URL("references/rubric.md", dir), "utf8");
