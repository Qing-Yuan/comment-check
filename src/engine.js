// The contract between the engine and everything that uses it (UI, evals).
// Keep this signature and the Verdict shape stable; change the internals freely.
import { readDocx } from "./docx.js";

export const STATUSES = ["addressed", "partial", "not_addressed", "needs_discussion"];

/**
 * @typedef {{ id: string, author: string, date: string, text: string, anchorText: string, paragraphIndex: number }} Comment
 * @typedef {{ commentId: string, status: typeof STATUSES[number], evidence: string, reason: string }} Verdict
 *
 * @param {Buffer} oldDocx  earlier version, containing the reviewers' comments
 * @param {Buffer} newDocx  revised version
 * @returns {Promise<{ comments: Comment[], verdicts: Verdict[] }>}
 */
export async function check(oldDocx, newDocx) {
  const oldDoc = await readDocx(oldDocx);
  const newDoc = await readDocx(newDocx);

  // TODO(engine): replace this stub with the agent loop (tools + skills/comment-check).
  const verdicts = oldDoc.comments.map((c) => ({
    commentId: c.id,
    status: "needs_discussion",
    evidence: "",
    reason: `Stub verdict: engine not built yet (new version has ${newDoc.paragraphs.length} paragraphs).`,
  }));

  return { comments: oldDoc.comments, verdicts };
}
