# comment-check

Were the reviewers' comments **actually** addressed?

Upload a Word document with reviewer comments and its revised version. An AI agent checks each comment against the new version and tells you whether it was addressed, partly addressed, ignored, or needs a discussion, with the evidence.

Built for Project 5 of the Agentic Engineering with Claude Code course. Product brief: [PLAN.md](PLAN.md).

## Getting started

Needs Node 22 or later.

```sh
npm install
cp .env.example .env    # then put the OpenCode Go key in .env
npm run dev             # http://localhost:3000
```

Try it with the sample files in `evals/cases/garden/` (`old.docx` and `new.docx`).

## Layout

| Path | What's there |
|---|---|
| `src/server.js` | Express server: serves `public/` and `POST /api/check` |
| `src/engine.js` | `check(old, new)`: the contract the UI and evals rely on (currently a stub) |
| `src/docx.js` | Reads paragraphs and native Word comments from a .docx |
| `src/llm.js` | OpenCode Go client (OpenAI-compatible) |
| `public/index.html` | Upload form and verdict cards |
| `skills/comment-check/` | Agent skill: the judging method and rubric |
| `evals/` | Known-answer cases and the scoring script (`npm run eval`) |
| `scripts/make-samples.js` | Generates fictional sample document pairs (`npm run samples`) |

## Working together

Branch, then open a pull request. Don't push straight to `main`. See [CLAUDE.md](CLAUDE.md) for conventions both of our Claude sessions follow.
