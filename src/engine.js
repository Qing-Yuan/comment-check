// The contract between the engine and everything that uses it (UI, evals).
// Keep this signature and the Verdict shape stable; change the internals freely.
import { readDocx } from "./docx.js";
import { baselineCheck } from "./baseline.js";
import { findIssues, applyIssuesToVerdicts } from "./checks.js";
import { locateParagraph } from "./text.js";

export const STATUSES = ["addressed", "partial", "not_addressed", "needs_discussion"];

/**
 * @typedef {{ id: string, author: string, date: string, text: string, anchorText: string, paragraphIndex: number }} Comment
 * @typedef {{ commentId: string, status: typeof STATUSES[number], evidence: string, reason: string,
 *             suggestion: string, edit: { find: string, replace: string } | null, newParagraphIndex: number,
 *             unjudged?: true }} Verdict
 *   unjudged: true when the engine could not judge this comment even after retrying (status is then a placeholder)
 *   evidence: shortest exact phrase of the new version that addresses the comment ("" if none)
 *   suggestion: concrete edit that would address the comment ("" when addressed)
 *   edit: the same edit as exact text the UI can apply: replace `find` (phrase that exists in the new version) with
 *         `replace`, or, when `find` is "", add `replace` as a new paragraph after newParagraphIndex. null when none
 *   newParagraphIndex: paragraph of the NEW version where the response is, or where one belongs
 * @typedef {{ paragraphIndex: number, sumText?: string, message: string, suggestion: string }} Issue
 *   a mistake in the new version itself, computed by code (src/checks.js): amounts that do not add up to the stated
 *   total, or placeholders ($X, [amount], [registration closing date], TBD) never replaced. sumText, for the first kind, is the correct sum, so
 *   the UI can tell when a comment card already explains the mistake
 *
 * @param {Buffer} oldDocx  earlier version, containing the reviewers' comments
 * @param {Buffer} newDocx  revised version
 * @param {{ replies?: Record<string, string> }} [options]  replies: the author's justification per comment id, to be weighed by the judge
 * @returns {Promise<{ comments: Comment[], verdicts: Verdict[], issues: Issue[], newParagraphs: {index:number,style:string,text:string}[],
 *                     mode: "agent" | "claude-cli" | "offline" | "jev" | "jev-hybrid" }>}
 *   mode "offline" is the word-matching baseline (COMMENT_CHECK_OFFLINE=1, evals only). "claude-cli" is the local stopgap used when there is no API key. "jev" and "jev-hybrid" are the opt-in experiment (COMMENT_CHECK_ENGINE, src/jev.js): Jev decides the status; "jev" leaves evidence, suggestion and edit empty, "jev-hybrid" has the agent write them for comments that are not addressed.
 */
const RETRIES = 2; // extra passes over comments the engine could not judge

export async function check(oldDocx, newDocx, { replies = {} } = {}) {
  const oldDoc = await readDocx(oldDocx);
  const newDoc = await readDocx(newDocx);

  const issues = findIssues(newDoc.paragraphs);
  let judge; // (comments) => verdicts, using only those comments
  let mode;
  if (process.env.COMMENT_CHECK_OFFLINE === "1") {
    // Explicit opt-in only (evals use it as the word-matching baseline). Never the default.
    judge = async (comments) => baselineCheck({ ...oldDoc, comments }, newDoc);
    mode = "offline";
  } else if (process.env.COMMENT_CHECK_ENGINE === "jev" || process.env.COMMENT_CHECK_ENGINE === "jev-hybrid") {
    // Experiment (src/jev.js): opt-in only, never the default.
    if (!process.env.OPENCODE_API_KEY) throw new Error(`COMMENT_CHECK_ENGINE=${process.env.COMMENT_CHECK_ENGINE} needs OPENCODE_API_KEY (Jev is served by OpenCode Go).`);
    const { jevCheck, jevHybridCheck } = await import("./jev.js");
    mode = process.env.COMMENT_CHECK_ENGINE;
    const run = mode === "jev" ? jevCheck : jevHybridCheck;
    judge = (comments) => run({ ...oldDoc, comments }, newDoc, STATUSES, issues, replies);
  } else if (process.env.OPENCODE_API_KEY) {
    const { agentCheck } = await import("./agent.js");
    judge = (comments) => agentCheck({ ...oldDoc, comments }, newDoc, STATUSES, issues, replies);
    mode = "agent";
  } else {
    // No API key: a local stopgap that asks Claude Code on this computer, if it is installed.
    const { claudeCliAvailable, claudeCliCheck } = await import("./claude-cli.js");
    if (!(await claudeCliAvailable()))
      throw new Error("OPENCODE_API_KEY is not set and Claude Code (`claude`) was not found. Add the key to .env (see .env.example) and restart the server: comments are judged by an AI model that reads both versions.");
    judge = (comments) => claudeCliCheck({ ...oldDoc, comments }, newDoc, STATUSES, issues, replies);
    mode = "claude-cli";
  }

  let verdicts = await judge(oldDoc.comments);
  // Every comment must get a real verdict. Ones the engine could not judge (it left them out, ran out of
  // rounds, or failed) are tried again, one comment per call so that one bad answer cannot hide another.
  for (let pass = 1; pass <= RETRIES; pass++) {
    const pending = verdicts.filter((v) => v.unjudged).map((v) => oldDoc.comments.find((c) => c.id === v.commentId));
    if (!pending.length) break;
    console.warn(`${pending.length} comment(s) not judged yet; trying again one by one (pass ${pass} of ${RETRIES}).`);
    // The agent already judges one comment per loop with its own concurrency cap, so it gets them all in one
    // call; one call per comment would start an uncapped number of loops at once. Claude Code calls are queued.
    const again = mode === "agent" ? await judge(pending) : (await Promise.all(pending.map((c) => judge([c])))).flat();
    verdicts = verdicts.map((v) => again.find((a) => a.commentId === v.commentId && !a.unjudged) ?? v);
  }
  // One verdict per comment, always: a comment an engine never mentioned is reported as not judged.
  verdicts = oldDoc.comments.map(
    (c) =>
      verdicts.find((v) => v.commentId === c.id) ?? {
        commentId: c.id, status: "needs_discussion", unjudged: true, evidence: "", suggestion: "", edit: null,
        reason: "This comment was not judged; please review it by hand.",
        // c.paragraphIndex is in the OLD version; find its descendant in the new one
        newParagraphIndex: locateParagraph(oldDoc.paragraphs[c.paragraphIndex]?.text ?? c.anchorText, newDoc.paragraphs, c.paragraphIndex),
      },
  );
  // A fix that answers the comment but does not add up is only partly addressed.
  return { comments: oldDoc.comments, verdicts: applyIssuesToVerdicts(verdicts, issues), issues, newParagraphs: newDoc.paragraphs, mode };
}
