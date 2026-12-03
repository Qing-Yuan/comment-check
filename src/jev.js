// Experimental engine: Jev (TypeSafe's System One model) decides whether each comment was addressed. Opt in with
// COMMENT_CHECK_ENGINE=jev (status only) or jev-hybrid (status from Jev, the agent writes the text for comments
// that are not addressed). See src/llm.js `systemOne` for the API.
//
// Jev does not write text, and it has no tools: the code picks the context (the passage the comment was on, its
// new version, the other new passages most related to the comment) and puts it in the state. It answers one
// choice question (the status, with probabilities and a confidence) and two yes/no questions (does the new text
// respond; is it correct and consistent). The numeric checks stay in src/checks.js.
import { systemOne } from "./llm.js";
import { stems, jaccard, locateParagraph } from "./text.js";
import { describeIssues } from "./checks.js";

const CONCURRENCY = 4;
const RELATED = 4; // other new passages shown besides the one the comment's passage became
const norm = (t) => String(t ?? "").replace(/\s+/g, " ").trim();

// What each status means, in the words of skills/comment-check/references/rubric.md.
export const CRITERIA = {
  addressed: "The revised text does what the comment asked, completely and correctly. The fix may use completely different words.",
  partial: "The revised text does part of what the comment asked, or does it with a mistake (for example numbers that do not add up, or a value left as a placeholder such as $X or [date]).",
  not_addressed: "The revised text does not respond to the comment: it is unchanged, only reworded, or the change is about something else.",
  needs_discussion: "The comment is a question or a disagreement that editing the text cannot settle, or it is too unclear to judge.",
};

export const QUESTIONS = {
  status: { type: "choice", instructions: "Did the revised document address the reviewer's comment?", criteria: CRITERIA },
  responds: { type: "noul", instructions: "The revised text contains wording that responds to the reviewer's comment." },
  consistent: { type: "noul", instructions: "The text in that_paragraph_after is correct and consistent: any figures in it add up and nothing in it is left as a placeholder." },
};

/** The state Jev judges: the comment and the passages that matter, named so their roles are clear. */
export function buildState(comment, { oldDoc, newDoc, issues = [], replies = {} }) {
  const before = oldDoc.paragraphs[comment.paragraphIndex]?.text ?? comment.anchorText ?? "";
  const index = locateParagraph(before, newDoc.paragraphs, comment.paragraphIndex);
  const query = stems(`${comment.text} ${comment.anchorText ?? ""}`);
  const related = newDoc.paragraphs
    .filter((p) => p.index !== index && p.text.trim())
    .map((p) => ({ p, score: jaccard(query, stems(p.text)) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, RELATED)
    .map((x) => x.p);
  const state = {
    reviewer_comment: comment.text,
    passage_the_comment_was_attached_to: comment.anchorText || before,
    that_paragraph_before: before,
    that_paragraph_after: newDoc.paragraphs[index]?.text ?? "",
    other_passages_after_that_may_respond: related.map((p) => p.text),
  };
  if (replies[comment.id]) state.author_reply_to_the_comment = replies[comment.id];
  // Only mistakes in that paragraph: one elsewhere would make Jev call this fix inconsistent.
  const mine = issues.filter((i) => i.paragraphIndex === index);
  if (mine.length) state.mistakes_found_by_code_in_that_paragraph_after = describeIssues(mine);
  return { state, index };
}

/** Jev's answers -> a status. The yes/no questions only correct the choice when they are clear. */
export function decide(answers, { hasReply = false } = {}) {
  const pick = answers.status;
  const responds = answers.responds?.noul;
  const consistent = answers.consistent?.noul;
  let status = pick?.choice;
  if (status === "needs_discussion" || !status) return status ?? "needs_discussion";
  if (typeof responds === "number" && responds < 0.25 && !hasReply) status = "not_addressed";
  else if (status === "addressed" && typeof consistent === "number" && consistent < 0.3) status = "partial";
  return status;
}

const percent = (p) => `${Math.round((p ?? 0) * 100)}%`;
const describe = (answers) => {
  const probs = answers.status?.probabilities ?? {};
  const shown = Object.entries(probs).filter(([, p]) => p >= 0.01).sort((a, b) => b[1] - a[1]).map(([k, p]) => `${k.replace("_", " ")} ${percent(p)}`);
  return `Jev: ${shown.join(", ")} (confidence ${Number(answers.status?.confidence ?? 0).toFixed(2)}).`;
};

async function judgeOne(comment, ctx) {
  const { state, index } = buildState(comment, ctx);
  const { answers, usage } = await systemOne({ state, questions: QUESTIONS });
  const status = decide(answers, { hasReply: !!ctx.replies[comment.id] });
  if (process.env.JEV_DEBUG) console.error(`[jev] ${comment.id}`, JSON.stringify({ status, answers: { status: answers.status, responds: answers.responds, consistent: answers.consistent } }));
  ctx.stats.requests++;
  ctx.stats.inputTokens += usage?.input_tokens ?? 0;
  return {
    commentId: comment.id,
    status,
    evidence: "", // Jev writes no text; the card highlights the whole passage
    reason: describe(answers),
    suggestion: "",
    edit: null,
    newParagraphIndex: index,
    confidence: answers.status?.confidence,
  };
}

/** Same contract as agentCheck: one verdict per comment, `unjudged` when the call failed. */
export async function jevCheck(oldDoc, newDoc, statuses, issues = [], replies = {}) {
  const ctx = { oldDoc, newDoc, issues, replies, stats: { requests: 0, inputTokens: 0 } };
  const results = new Array(oldDoc.comments.length);
  let next = 0;
  async function worker() {
    while (next < oldDoc.comments.length) {
      const i = next++;
      const c = oldDoc.comments[i];
      try {
        results[i] = await judgeOne(c, ctx);
      } catch (err) {
        results[i] = {
          commentId: c.id, status: "needs_discussion", unjudged: true, evidence: "", suggestion: "", edit: null,
          reason: `Could not check this comment: ${err.message}`,
          newParagraphIndex: locateParagraph(oldDoc.paragraphs[c.paragraphIndex]?.text ?? c.anchorText, newDoc.paragraphs, c.paragraphIndex),
        };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, oldDoc.comments.length) }, worker));
  if (process.env.JEV_DEBUG) console.error(`[jev] ${ctx.stats.requests} requests, ${ctx.stats.inputTokens} input tokens`);
  return results.map(({ confidence, ...verdict }) => verdict); // the Verdict shape has no confidence field
}

/**
 * Jev decides the status; the agent writes evidence, reason, suggestion and the one-click edit for the comments
 * Jev says are not addressed. When the agent disagrees (finds it addressed) the comment becomes "needs
 * discussion", with both opinions in the reason: a disagreement is the uncertainty signal.
 */
export async function jevHybridCheck(oldDoc, newDoc, statuses, issues = [], replies = {}) {
  const { agentCheck } = await import("./agent.js");
  const verdicts = await jevCheck(oldDoc, newDoc, statuses, issues, replies);
  const open = verdicts.filter((v) => !v.unjudged && v.status !== "addressed");
  if (!open.length) return verdicts;
  const comments = open.map((v) => oldDoc.comments.find((c) => c.id === v.commentId));
  const written = await agentCheck({ ...oldDoc, comments }, newDoc, statuses, issues, replies);
  return verdicts.map((v) => {
    const w = written.find((x) => x.commentId === v.commentId);
    if (!w || w.unjudged) return v; // the agent failed: keep Jev's verdict without text
    if (w.status === "addressed") {
      return { ...v, status: "needs_discussion", reason: `Jev and the agent disagree. The agent: ${w.reason}\n${v.reason}`, evidence: w.evidence, newParagraphIndex: w.newParagraphIndex };
    }
    return { ...w, reason: `${w.reason}\n${v.reason}` }; // Jev's line on its own line, below the explanation
  });
}
