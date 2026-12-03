# comment-check

See PLAN.md for the product brief. Two people work on this repo in parallel.

## Conventions

- Node 22+, ES modules, no build step. Front end is plain HTML/JS in `public/`.
- Keep dependencies minimal; ask before adding one.
- Never read, print or commit `.env`. The OpenCode Go key lives only there.
- Do not change the `check()` signature or the Verdict shape in `src/engine.js` without updating the UI and `evals/run.js` in the same change.
- Sample documents must be fictional. Never commit real work documents.
- Work on a branch and open a pull request; don't push straight to `main`.

## Agent loop rules

- Hard cap on rounds, and the counter must actually increment.
- Trim conversation history; don't resend everything forever.
- Keep the system prompt stable (no timestamps or request ids at the top) so prompt caching works.
- The agent ends by calling `submit_verdict`; never parse free text for the verdict.

## Commands

- `npm run dev`: start at http://localhost:3000
- `npm run samples`: regenerate the sample .docx pairs in `evals/cases/`
- `npm run eval`: score the engine against `evals/cases/`
- `npm test`: unit tests (`test/`): the .docx writer, the static-file path guard, the Windows `claude` shim lookup
