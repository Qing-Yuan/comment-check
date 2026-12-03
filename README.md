# comment-check

Were the reviewers' comments **actually** addressed?

Upload a Word document with reviewer comments and its revised version. An AI agent checks each comment against the new version and tells you whether it was addressed, partly addressed, ignored, or needs a discussion, with the evidence.

Built for Project 5 of the Agentic Engineering with Claude Code course. Product brief: [PLAN.md](PLAN.md).

## Demo

<video src="https://github.com/Qing-Yuan/comment-check/raw/main/demo-video/comment-check-demo.mp4" controls muted width="100%"></video>

If the video doesn't play here, open [demo-video/comment-check-demo.mp4](demo-video/comment-check-demo.mp4).

## Getting started

Needs Node 22 or later.

```sh
npm install
cp .env.example .env    # then put the OpenCode Go key in .env
npm run dev             # http://localhost:3000
```

http://localhost:3000 is the landing page; the app itself is at http://localhost:3000/app. Drop `evals/cases/garden/old.docx` and `new.docx` (or the `workshop` and `ledger` cases) onto the two upload zones.

### Which model judges the comments

1. **`OPENCODE_API_KEY` set:** the app's own agent (`src/agent.js`) runs, with tools and a round cap.
2. **No key, but Claude Code (`claude`) is installed:** a local stopgap (`src/claude-cli.js`) sends both documents to `claude -p` in one call, using your own Claude login. It counts against your Claude plan and runs one check at a time. A notice on the page says when this is used.
3. **Neither:** the check fails with a message saying to add the key.

The word-matching baseline (`src/baseline.js`) is never used by the app. It only exists to score against in evals.

On each comment that is not addressed, **Use suggested edit** puts the model's exact wording into the document (where something is unknown the wording has a placeholder for the author to fill in: `$X`, `$Y` for money amounts and a short labelled bracket such as `[registration closing date]` or `[number of volunteers]` for anything else; the button is greyed out only when the model gave advice and no wording), and **Reply to comment** lets the author write why it was left as it is. A reply goes to the judge on the next re-check, where a reasonable justification can make the comment "addressed", and into the download as an "Author" comment.

Click a comment (or its highlighted text, or start a reply) and its card lines up with the text it is about, so both are on screen together; the other cards move up and down around it, a long card scrolls inside itself, and a pill just above the column brings back any cards pushed out of view. Escape, or a click elsewhere in the document, lets the cards settle back.

Some mistakes are found by code instead of by the model, in `src/checks.js`, because models add up badly and miss blanks: amounts that don't add up to a stated total (whether the total comes before or after its parts), and placeholders (`$X`, `[amount]`, `[registration closing date]`, `TBD`) that were never replaced. The browser runs the same file while you type, so a card appears or disappears as you fill in values. A fix that answers a comment but has such a mistake is shown as "Partially", and the model is also told to flag values that don't make sense in context (a line item larger than the whole budget, a date in the past).

**Experiment, Jev:** `COMMENT_CHECK_ENGINE=jev` (or `jev-hybrid`) swaps the model for Jev, which answers typed questions about a state (the comment, the passage it was on, the revised passage and the most related ones) with probabilities instead of writing text. On the sample cases it scores the same as the agent in about a second instead of a minute, but it cannot write the evidence phrase, the reason or the suggested edit, so `jev` alone gives bare cards and `jev-hybrid` brings in the agent for the comments that are not addressed. Compare with `COMMENT_CHECK_ENGINE=jev npm run eval` (the eval also prints the time spent). It is never the default.

### Settings

| Variable | Default | What it does |
|---|---|---|
| `OPENCODE_API_KEY` | empty | Key for the app's own agent (see above) |
| `LLM_BASE_URL`, `LLM_MODEL` | OpenCode Go, `deepseek-v4.1-flash` | Model endpoint for the agent |
| `CLAUDE_CLI_MODEL` | Claude Code's default | Model for the local stopgap, for example `haiku` |
| `CLAUDE_BIN` | looked up automatically | Path to `claude` (or its `cli.js`) if the app can't find Claude Code, mainly on Windows |
| `COMMENT_CHECK_OFFLINE` | unset | `1` forces the word-matching baseline (used by `npm run eval:baseline`) |
| `COMMENT_CHECK_ENGINE` | unset | Experiment: `jev` lets Jev (a System One decision model on OpenCode Go) decide each comment's status in about a second, with no evidence, reason or suggested edit; `jev-hybrid` does that and then has the agent write those for comments that are not addressed. Needs `OPENCODE_API_KEY`. `JEV_MODEL` (default `jev-1.14`) and `JEV_BASE_URL` override the model and endpoint |
| `PORT` | `3000` | Server port |

### Commands

| Command | What it does |
|---|---|
| `npm run dev` / `npm start` | Start the app (`dev` restarts on file changes) |
| `npm run eval` | Score the engine against `evals/cases/` |
| `npm run eval:baseline` | Score the word-matching baseline instead, for comparison |
| `npm run samples` | Regenerate the fictional sample .docx pairs |
| `npm run importmap` | Regenerate `src/importmap.json` after changing the editor packages |

## Layout

| Path | What's there |
|---|---|
| `src/server.js` | Express server: serves `public/` and the editor's modules, `POST /api/check`, `POST /api/docx` |
| `src/engine.js` | `check(old, new)`: the contract the UI and evals rely on; picks the engine (above) |
| `src/agent.js` | The agent loop: tools, round cap, trimmed history, ends with `submit_verdict` |
| `src/claude-cli.js` | Local stopgap engine using Claude Code |
| `src/checks.js` | Mistakes found by code (amounts that don't add up) |
| `src/baseline.js`, `src/text.js` | Word-matching baseline and its text helpers |
| `src/skill.js` | Loads the judging method from `skills/comment-check/` for every engine |
| `src/writer.js` | Writes the edited document back to .docx, with open comments as Word comments |
| `src/importmap.json` | Generated by `npm run importmap`: lets the browser load the editor from `node_modules` (no build step) |
| `src/docx.js` | Reads paragraphs and native Word comments from a .docx |
| `src/llm.js` | OpenCode Go client: chat (OpenAI-compatible) and `systemOne` for Jev |
| `src/jev.js` | Experimental engine: Jev decides the status (`COMMENT_CHECK_ENGINE=jev` or `jev-hybrid`) |
| `public/landing.html` | Landing page (served at `/`): product name, logo, the problem and how it works |
| `public/theme.js`, `public/theme.css` | Light or dark mode for both pages: the page follows the system setting until the sun/moon button saves a choice (kept even when it matches the system at that moment; clear the site data to follow the system again). `theme.css` holds the dark colours and the pieces both pages share (toggle button, logo); it also applies them when the system is dark and the script does not run |
| `public/index.html`, `public/app.js` | The app (served at `/app`): drag-and-drop upload, the editable document (TipTap) with comments at the side, re-check and download |
| `public/logo.svg`, `public/logo-dark.svg`, `public/favicon*.svg` | The logo: two Cs, the first a comment bubble, the second closed by a check (cobalt and navy, with a lighter version for dark mode); the favicon is the one-C cut for small sizes. Hand-built SVG following the [logo-design skill](https://github.com/kaankiziltug/logo-design-skill) |
| `skills/comment-check/` | Agent skill: the judging method and rubric |
| `evals/` | Known-answer cases and the scoring script |
| `scripts/` | `make-samples.js` (sample documents) and `make-importmap.js` |

### Dependencies

Beyond Express, Multer and JSZip: `@tiptap/*` (the editable document), `mammoth` (Word to HTML for the editor) and `docx` (editor content back to .docx with Word comments). Each exists for one job and nothing else uses it.

## Working together

Branch, then open a pull request. Don't push straight to `main`. See [CLAUDE.md](CLAUDE.md) for conventions both of our Claude sessions follow.
