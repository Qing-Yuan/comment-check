// Runs the engine on every case in evals/cases/ and scores it against expected.json.
// Each case folder holds old.docx, new.docx and expected.json ({ commentId: status }).
// Run: npm run eval
import { readdir, readFile } from "node:fs/promises";
import { check } from "../src/engine.js";

const casesDir = new URL("./cases/", import.meta.url);
let total = 0;
let correct = 0;

for (const entry of await readdir(casesDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const dir = new URL(`${entry.name}/`, casesDir);
  const [oldDocx, newDocx, expected] = await Promise.all([
    readFile(new URL("old.docx", dir)),
    readFile(new URL("new.docx", dir)),
    readFile(new URL("expected.json", dir), "utf8").then(JSON.parse),
  ]);

  const { verdicts } = await check(oldDocx, newDocx);
  for (const v of verdicts) {
    const want = expected[v.commentId];
    if (!want) continue;
    total++;
    const ok = v.status === want;
    if (ok) correct++;
    console.log(`${ok ? "PASS" : "FAIL"}  ${entry.name} #${v.commentId}: got ${v.status}, expected ${want}`);
  }
}

console.log(`\nAccuracy: ${correct}/${total} (${total ? Math.round((100 * correct) / total) : 0}%)`);
