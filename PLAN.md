# Project brief: comment-check

Working name; rename before the landing page.

## Problem

Documents at work go back and forth between several reviewers, each leaving Word comments. When a new version comes back, someone has to check that every comment was **properly** addressed. Comments get marked resolved, or answered "done", while the text barely changed, or the fix lands somewhere else in the document.

## User

Anyone who owns a Word document going through multi-reviewer rounds (starting with us).

## What it does

1. [done] Upload the **old version with native Word comments** and the **new version**.
2. [done] For each comment, an AI agent judges: **addressed / partial / not addressed / needs discussion**, citing evidence from the new version and a short reason.
3. [done] Output:
   - Dashboard of verdicts, with human override
   - Per-reviewer summary ("here's how your comments were handled")
   - Stretch: export a .docx with unaddressed comments re-inserted for the next round

## "Something new"

- **Our own agentic loop with tools**, so the agent can find fixes that moved, were rewritten or were added elsewhere:
  `get_comment`, `get_section`, `search_doc`, `diff_section`, `submit_verdict`.
  Avoid the Lunch Uncle bugs on purpose: round counter that actually increments, trimmed history, stable system prompt (cache-friendly).
- **A custom skill** (`skills/comment-check/`) holding the judging method and rubric. Used by our agent (loaded on demand) and usable directly in Claude Code.
- **Evals**: known-answer sample document pairs (`evals/cases/`), scoring simple pairing vs the agent, and prompt/model variants.

## Interfaces

- `src/engine.js`: `check(oldDocx, newDocx) → { comments, verdicts }`, where each verdict is `{ commentId, status, evidence, reason }`. The UI and evals depend only on this.
- `src/docx.js`: `readDocx(buffer) → { paragraphs, comments }`.
- `src/llm.js`: `chat({ messages, tools, model })`, OpenCode Go (OpenAI-compatible).

## Improvement ideas (backlog)

From Huiwen's first run:

1. After "Check", show the new document with the unaddressed comments re-inserted as native Word comments (extends the stretch goal above: export a .docx). Needs a docx writer in `src/docx.js` that adds `comments.xml` entries and anchors them in the new version.
2. Claude replies to each re-inserted comment, explaining why it counts as not addressed or partial (the verdict `reason` + `evidence`).
3. Claude suggests concrete edits for each unaddressed comment (suggested replacement text, and where in the document it belongs). Likely a new `suggestion` field on Verdict; update the UI and `evals/run.js` in the same change.

More ideas:

4. Track-changes output: write the suggested edits as Word tracked changes, so the author can accept or reject each one.
5. [partly: editable document with comments at the side, plus a read-only original; no old/new diff] Side-by-side diff view of old vs new, with each comment's anchor and the evidence highlighted in place.
6. [done] Jump from a verdict card to the evidence paragraph in the new document.
7. [done (in the UI; included in the export)] Human override on each verdict (already in the brief), saved and included in the export.
8. [partly: counts per reviewer in the UI] Per-reviewer summary and a "ready to send" checklist for each reviewer (already in the brief).
9. Multi-round history: upload v3 and see which comments carried over from v1/v2, and how many rounds each has been open.
10. Handle threaded Word replies and comments already marked "resolved" (flag resolved-but-unchanged ones, the exact problem in the brief).
11. Confidence score per verdict, with low-confidence ones routed to `needs_discussion`.
12. [done: cards sorted worst first] Priority/severity sorting so factual errors surface before style nits.
13. Draft the reply to the reviewer ("Changed X in section 3 as you asked") for the addressed ones.
14. Support Google Docs / PDF input, and documents with more than two versions.
15. Progress streaming in the UI while the agent works (comment 2 of 4), plus a cost/time readout.
16. Eval cases for the new features (suggestion quality, re-inserted comments round-trip in Word).

## Deliverables (from the brief)

- [ ] Product thinking process (Product Pal run)
- [ ] App with AI back-end (OpenCode Go)
- [ ] Landing page with product name and logo
- [ ] "Something new" (above)
- [ ] Demo video
- [ ] Live presentation
- [ ] Optional: deploy
