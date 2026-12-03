// Offline engine: no LLM. Used when OPENCODE_API_KEY is not set, and as the "simple pairing"
// baseline that the agent is scored against in evals.
//
// Idea: a comment is addressed if the new version contains words that the comment mentions
// and that were not in the old version (count went up). Cosmetic rewording adds nothing the
// reviewer asked about, so it stays "not addressed".
import { stems, locateParagraph } from "./text.js";

function counts(paragraphs) {
  const m = new Map();
  for (const p of paragraphs) for (const s of stems(p.text)) m.set(s, (m.get(s) ?? 0) + 1);
  return m;
}

export function baselineCheck(oldDoc, newDoc) {
  const before = counts(oldDoc.paragraphs);
  const after = counts(newDoc.paragraphs);
  const grew = new Set([...after].filter(([s, n]) => n > (before.get(s) ?? 0)).map(([s]) => s));

  return oldDoc.comments.map((c) => {
    const wanted = new Set(stems(c.text));
    let best = { index: -1, hits: 0 };
    for (const p of newDoc.paragraphs) {
      if (/^Heading|^Title/.test(p.style)) continue; // a heading is a label, not a response
      const hits = new Set(stems(p.text).filter((s) => wanted.has(s) && grew.has(s))).size;
      if (hits > best.hits) best = { index: p.index, hits };
    }
    const oldPara = oldDoc.paragraphs[c.paragraphIndex]?.text ?? c.anchorText;

    if (best.hits > 0) {
      // The sentence with the most new words from the comment, cut down to the phrase around them.
      const sentences = newDoc.paragraphs[best.index].text.split(/(?<=[.!?])\s+/);
      const score = (t) => new Set(stems(t).filter((x) => wanted.has(x) && grew.has(x))).size;
      const tokens = sentences.reduce((a, b) => (score(b) > score(a) ? b : a)).match(/\S+/g);
      const hit = tokens.map((t) => stems(t).some((x) => wanted.has(x) && grew.has(x)));
      const mine = tokens.map((t) => stems(t).some((x) => wanted.has(x)));
      let from = hit.indexOf(true);
      let to = hit.lastIndexOf(true);
      while (from > 0 && mine[from - 1]) from--; // "volunteer" next to the new word "coordinator"
      while (to < tokens.length - 1 && mine[to + 1]) to++;
      const phrase = tokens.slice(from, to + 1).join(" ").replace(/[.,;:!?]+$/, "");
      const inPhrase = new Set(stems(phrase));
      const echoed = [...new Set((c.text.match(/[A-Za-z0-9$%]+/g) ?? []).filter((w) => stems(w).some((x) => inPhrase.has(x))))];
      return {
        commentId: c.id,
        status: "addressed",
        evidence: phrase,
        reason: `The new text says "${phrase}", which picks up ${echoed.map((w) => `"${w}"`).join(", ")} from the comment (offline word-matching check, not a reading of the text).`,
        suggestion: "",
        edit: null,
        newParagraphIndex: best.index,
      };
    }
    const index = locateParagraph(oldPara, newDoc.paragraphs, c.paragraphIndex);
    return {
      commentId: c.id,
      status: "not_addressed",
      evidence: newDoc.paragraphs[index]?.text ?? "",
      reason: "Nothing in the revised version responds to this comment: no new wording related to it was found (offline word-matching check).",
      suggestion: `Revise this passage to respond to the comment: "${c.text}"`,
      edit: null,
      newParagraphIndex: index,
    };
  });
}
