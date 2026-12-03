// Checks that are computed by code, not judged by a model: models are unreliable at adding up and at
// noticing a blank that was never filled in. The same file runs on the server (handed to the model as
// facts, and used to stop a flawed fix from being called "addressed") and in the browser (live cards
// while the author types). It must stay plain JavaScript with no imports.
//
// Checks today:
//  - amounts listed with a stated total must add up, whichever comes first
//    ("Soil $5,000, tools $3,000, totaling $8,000", "Total $8,000, broken down as soil $5,000, tools $3,000", and
//    "Equipment is budgeted at $8,000, broken down as ..." with no total word)
//  - placeholders left in the text ($X, [amount], [registration closing date], TBD) have not been replaced by real values

const AMOUNT = /([$€£¥])\s?(\d[\d,]*(?:\.\d+)?)/g;
const TOTAL_WORD = /\b(totall?ing|totall?ed|totals?|sum(?:ming)?(?:\s+to)?|adds?\s+up\s+to|comes?\s+to|equals?)\b/i;
// An amount right after the total word, allowing a short link word: "totaling $8", "total of $8", "comes to $8", "total: $8".
const STATED = /^\s*(?:(?:of|is|was|to|at|will be)\s+)?[:=]?\s*([$€£¥])\s?(\d[\d,]*(?:\.\d+)?)/i;
// After a total, words that introduce its complete breakdown ("including" is left out: it may list only some items).
const BREAKDOWN = /^[\s,;:(–-]*(?:broken down(?: as| into)?|breakdown(?: of| is)?|made up of|consisting of|comprising|split(?: as| into)?|divided(?: as| into)?|:)/i;
// The same without the bare colon, for a total with no total word: "Equipment is budgeted at $4,000, broken down as ...".
const BREAKDOWN_WORDS = /^[\s,;(–-]*(?:broken down(?: as| into)?|breakdown(?: of| is)?|made up of|consisting of|comprising|split(?: as| into)?|divided(?: as| into)?)/i;
// Blanks the author is expected to fill in: "$X" for money, "TBD" (upper case only), and labelled brackets for anything
// else: "[amount]", "[name]", "[insert ...]", "[registration closing date]".
const BLANK = /\$[A-Z]\b|\bTBD\b/g;
const BRACKETED_BLANK = /\[(?:name|amount|date|number|figure|value|insert\b[^\]]*|e\.g\.[^\]]*|to be [^\]]*)\]/gi;
// A labelled blank for a value that is not money: lower-case words in brackets, such as "[registration closing date]" or
// "[number of volunteers]". Brackets that start with a capital or a digit ("[Smith 2020]", "[1]") are citations, and "[sic]" is a mark.
const LABELLED_BLANK = /\[(?!sic\])[a-z][a-z' -]{1,60}\]/g;

const money = (n, symbol) => `${symbol}${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const sentences = (text) => text.split(/(?<=[.!?])\s+(?=[A-Z(])/);
const read = (part) => [...part.matchAll(AMOUNT)].map((m) => ({ symbol: m[1], value: Number(m[2].replace(/,/g, "")) }));
const sum = (amounts) => amounts.reduce((a, x) => a + x.value, 0);
const same = (a, b) => Math.abs(a - b) < 0.005;

/** @returns {{ kind: "sum", paragraphIndex: number, sumText: string, message: string, suggestion: string }[]} */
export function arithmeticIssues(paragraphs) {
  const out = [];
  const report = (paragraphIndex, parts, stated) =>
    out.push({
      kind: "sum",
      paragraphIndex,
      sumText: money(sum(parts), stated.symbol),
      message: `The amounts ${parts.map((x) => money(x.value, x.symbol)).join(" + ")} add up to ${money(sum(parts), stated.symbol)}, but the text says the total is ${money(stated.value, stated.symbol)}.`,
      suggestion: `Change the amounts so they add up to ${money(stated.value, stated.symbol)}, or change the stated total to ${money(sum(parts), stated.symbol)}.`,
    });

  for (const p of paragraphs) {
    for (const sentence of sentences(p.text)) {
      const word = sentence.match(TOTAL_WORD);
      if (!word) {
        // No total word: still a total with its breakdown when an amount is followed by an explicit breakdown phrase.
        const lead = [...sentence.matchAll(AMOUNT)][0];
        if (!lead) continue;
        const after = sentence.slice(lead.index + lead[0].length);
        if (!BREAKDOWN_WORDS.test(after)) continue;
        const stated = { symbol: lead[1], value: Number(lead[2].replace(/,/g, "")) };
        const parts = read(after);
        if (parts.length >= 2 && !same(sum(parts), stated.value)) report(p.index, parts, stated);
        continue;
      }
      const before = read(sentence.slice(0, word.index));
      const tail = sentence.slice(word.index + word[0].length);

      // Parts first, then the total: "Soil $5,000, tools $3,000, totaling $8,000". The stated total must directly
      // follow the word; with other words between ("total budget $20,000 including contingency") it may not be the
      // sum of these parts. Earlier amounts may be context ("a $12,000 budget: ..."), so any run of the last
      // amounts that adds up is enough.
      const direct = tail.match(STATED);
      if (before.length >= 2 && direct) {
        const stated = { symbol: direct[1], value: Number(direct[2].replace(/,/g, "")) };
        const consistent = Array.from({ length: before.length - 1 }, (_, i) => before.slice(i)).some((parts) => same(sum(parts), stated.value));
        if (!consistent) report(p.index, before, stated);
        continue;
      }

      // Total first, then its breakdown: "Total cost is $8,000, broken down as soil $5,000 and tools $3,000".
      const first = [...tail.matchAll(AMOUNT)][0];
      if (!first) continue;
      const rest = tail.slice(first.index + first[0].length);
      if (!BREAKDOWN.test(rest)) continue;
      const stated = { symbol: first[1], value: Number(first[2].replace(/,/g, "")) };
      const parts = read(rest);
      if (parts.length >= 2 && !same(sum(parts), stated.value)) report(p.index, parts, stated);
    }
  }
  return out;
}

/** Blanks that were never filled in. @returns {{ kind: "placeholder", paragraphIndex: number, message: string, suggestion: string }[]} */
export function placeholderIssues(paragraphs) {
  const out = [];
  for (const p of paragraphs) {
    const found = [...new Set([...(p.text.match(BLANK) ?? []), ...(p.text.match(BRACKETED_BLANK) ?? []), ...(p.text.match(LABELLED_BLANK) ?? [])])];
    if (!found.length) continue;
    out.push({
      kind: "placeholder",
      paragraphIndex: p.index,
      message: `Placeholders still need real values: ${found.join(", ")}.`,
      suggestion: "Replace each placeholder with the real figure or fact, then check that any amounts add up.",
    });
  }
  return out;
}

/** Everything the code can check in the new version's paragraphs. */
export const findIssues = (paragraphs) => [...arithmeticIssues(paragraphs), ...placeholderIssues(paragraphs)];

/** Findings as plain text lines for a prompt. */
export function describeIssues(issues) {
  return issues.length
    ? issues.map((i) => `- paragraph [${i.paragraphIndex}]: ${i.message}`).join("\n")
    : "(none found)";
}

/**
 * A verdict that says "addressed" cannot stand on a paragraph with a mistake: the change answers the
 * comment but is itself wrong or unfinished, so it is only partly addressed.
 */
export function applyIssuesToVerdicts(verdicts, issues) {
  return verdicts.map((v) => {
    const issue = v.status === "addressed" ? issues.find((i) => i.paragraphIndex === v.newParagraphIndex) : null;
    if (!issue) return v;
    return { ...v, status: "partial", reason: `${v.reason} But the new text has a mistake: ${issue.message}`, suggestion: issue.suggestion, edit: null };
  });
}
