// Runs the engine on every case in evals/cases/ and scores it against expected.json.
// Each case folder holds old.docx, new.docx and expected.json ({ commentId: status }). A status may be a list
// of acceptable statuses when the case only requires that the comment is not called addressed.
// Run: npm run eval
import { readdir, readFile } from "node:fs/promises";
// --baseline scores the word-matching baseline instead of the AI agent.
if (process.argv.includes("--baseline")) process.env.COMMENT_CHECK_OFFLINE = "1";
const { check } = await import("../src/engine.js");

const casesDir = new URL("./cases/", import.meta.url);
let total = 0;
let correct = 0;
let needSuggestion = 0;
let haveSuggestion = 0;
let haveEdit = 0;
let unjudged = 0;
let mode = "";
let seconds = 0; // time spent in check(), to compare engines

for (const entry of await readdir(casesDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const dir = new URL(`${entry.name}/`, casesDir);
  const [oldDocx, newDocx, expected] = await Promise.all([
    readFile(new URL("old.docx", dir)),
    readFile(new URL("new.docx", dir)),
    readFile(new URL("expected.json", dir), "utf8").then(JSON.parse),
  ]);

  const started = Date.now();
  const result = await check(oldDocx, newDocx);
  seconds += (Date.now() - started) / 1000;
  mode = result.mode;
  const { verdicts } = result;
  for (const v of verdicts) {
    const want = expected[v.commentId];
    if (!want) continue;
    total++;
    if (v.unjudged) unjudged++;
    if (v.status !== "addressed") { needSuggestion++; if (v.suggestion) haveSuggestion++; if (v.edit) haveEdit++; }
    const ok = [want].flat().includes(v.status);
    if (ok) correct++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${entry.name} #${v.commentId}: got ${v.status}, expected ${[want].flat().join(" or ")}`);
  }
}

console.log(`\nEngine mode: ${mode}\nUnaddressed verdicts with a suggestion: ${haveSuggestion}/${needSuggestion}, with an applicable edit: ${haveEdit}/${needSuggestion}`);
if (unjudged) {
  console.log(`NOT JUDGED: ${unjudged} comment(s) got no verdict from the engine`);
  process.exitCode = 1;
}
console.log(`Time in check(): ${seconds.toFixed(1)} s`);
console.log(`Accuracy: ${correct}/${total} (${total ? Math.round((100 * correct) / total) : 0}%)`);
