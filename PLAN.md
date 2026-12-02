# Project brief: comment-check

Working name; rename before the landing page.

## Problem

Documents at work go back and forth between several reviewers, each leaving Word comments. When a new version comes back, someone has to check that every comment was **properly** addressed. Comments get marked resolved, or answered "done", while the text barely changed, or the fix lands somewhere else in the document.

## User

Anyone who owns a Word document going through multi-reviewer rounds (starting with us).

## What it does

1. Upload the **old version with native Word comments** and the **new version**.
2. For each comment, an AI agent judges: **addressed / partial / not addressed / needs discussion**, citing evidence from the new version and a short reason.
3. Output:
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

## Deliverables (from the brief)

- [ ] Product thinking process (Product Pal run)
- [ ] App with AI back-end (OpenCode Go)
- [ ] Landing page with product name and logo
- [ ] "Something new" (above)
- [ ] Demo video
- [ ] Live presentation
- [ ] Optional: deploy
