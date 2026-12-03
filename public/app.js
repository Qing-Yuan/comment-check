// The app: upload two versions, edit the new one in a Word-like editor (TipTap), and see the
// comments that were not addressed in a column beside the text they belong to.
import { Editor, Mark, mergeAttributes } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Table, TableRow, TableHeader, TableCell } from "@tiptap/extension-table";
import { stackCards } from "./stack.js";
import { describeEdit, fitReplacement } from "./edit.js";
import { findIssues } from "/checks.js"; // the same code checks the server runs, here live while the author types

const $ = (id) => document.getElementById(id);
const LABELS = { addressed: "Addressed", partial: "Partially", not_addressed: "Not addressed", needs_discussion: "Needs discussion" };
const ORDER = ["not_addressed", "partial", "needs_discussion", "addressed"];
const REPLY_LABELS = { partial: "Only partly addressed", not_addressed: "Not addressed", needs_discussion: "Needs discussion" };

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
};
const norm = (t) => t.replace(/\s+/g, " ").trim();
const words = (t) => new Set((t.toLowerCase().match(/[a-z0-9]+/g) ?? []));

// A comment anchor: marks the text a comment belongs to. Several can overlap (excludes: "").
const DocComment = Mark.create({
  name: "docComment",
  inclusive: false,
  excludes: "",
  addAttributes() {
    return { cid: { default: null, parseHTML: (e) => e.getAttribute("data-cid"), renderHTML: (a) => ({ "data-cid": a.cid }) } };
  },
  parseHTML() { return [{ tag: "span[data-cid]" }]; },
  renderHTML({ HTMLAttributes }) { return ["span", mergeAttributes({ class: "cmark" }, HTMLAttributes), 0]; },
});

// Marks the text that addresses a comment (the evidence), shown in green.
const DocEvidence = Mark.create({
  name: "docEvidence",
  inclusive: false,
  excludes: "",
  addAttributes() {
    return { cid: { default: null, parseHTML: (e) => e.getAttribute("data-eid"), renderHTML: (a) => ({ "data-eid": a.cid }) } };
  },
  parseHTML() { return [{ tag: "span[data-eid]" }]; },
  renderHTML({ HTMLAttributes }) { return ["span", mergeAttributes({ class: "emark" }, HTMLAttributes), 0]; },
});

let data = null; // last /api/check response; data.verdicts[].status may be overridden by the user
let oldFile = null;
let tab = "revised";
let editor = null;
let origEditor = null; // read-only view of the old version
let origShown = null; // the oldHtml currently loaded into it
let oldHtml = "";

const isOpen = (v) => v.status !== "addressed";

// Mistakes in the new text itself (src/checks.js), as { issue, key }. They are recomputed from the editor as
// the author types (refreshIssues). One that a comment card already explains, or that was dismissed, is not
// shown again.
const dismissed = new Set();
const openIssues = () =>
  (data.issues ?? [])
    .map((issue) => ({ issue, key: issue.key }))
    .filter(
      ({ issue: i }) =>
        !dismissed.has(i.message) &&
        // a comment card that already names the correct sum explains a sum mistake
        !(i.sumText && data.verdicts.some((v) => isOpen(v) && `${v.reason} ${v.suggestion}`.includes(i.sumText))),
    );

// A short, stable id for a mistake: it depends on the mistake's message, not on the paragraph's text, so it
// survives typing in the flagged paragraph (the card is not rebuilt on every pause). Identical messages are
// told apart by order. Where a mistake sits is tracked separately (see `signature` and anchorAll).
const hash = (s) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

// Run the code checks over what is in the editor now, with positions from the current document.
// Returns true when the set of mistakes (or the paragraphs they are in) changed. Editor documents are
// immutable, so unchanged text since the last run (same document, same result list) costs nothing.
const signature = (issues) => (issues ?? []).map((i) => `${i.key}@${i.paragraphIndex}`).join();
let refreshed = { doc: null, issues: null };
function refreshIssues() {
  const doc = editor.state.doc;
  if (refreshed.doc === doc && refreshed.issues === data.issues) return false;
  const list = blocks();
  const before = signature(data.issues);
  const seen = new Map();
  data.issues = findIssues(list.map((b, index) => ({ index, text: b.text }))).map((issue) => {
    const base = hash(issue.message);
    const nth = seen.get(base) ?? 0;
    seen.set(base, nth + 1);
    return { ...issue, block: list[issue.paragraphIndex], key: `${base}-${nth}` };
  });
  refreshed = { doc, issues: data.issues };
  return signature(data.issues) !== before;
}

let issueTimer = null;
function scheduleIssues() {
  clearTimeout(issueTimer);
  issueTimer = setTimeout(() => {
    if (!data || !refreshIssues()) return;
    anchorAll(); // its own refreshIssues finds nothing new to do
    renderSummary();
    if (tab === "revised") renderSide();
  }, 350);
}
const comment = (v) => data.comments.find((c) => c.id === v.commentId) ?? {};

/* ---------- editor ---------- */

const extensions = () => [StarterKit.configure({ link: { openOnClick: false } }), Table, TableRow, TableHeader, TableCell, DocComment, DocEvidence];

function makeEditor() {
  editor = new Editor({
    element: $("editor"),
    extensions: extensions(),
    content: "",
    onUpdate: () => { schedulePlace(); scheduleIssues(); },
  });
  const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const BULLETS = icon('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/>');
  const NUMBERS = icon('<path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v4M3.8 13.5c.4-.9 2.2-.9 2.2.3 0 1-2.2 1.7-2.2 2.7H6M3.8 19.5h2.2l-1 1.3c.8 0 1.2.4 1.2 1 0 .8-1.6 1.1-2.4.4"/>');
  // [label (text or svg), accessible name, key for active state, command]; null is a divider
  const buttons = [
    ["B", "Bold", "bold", () => editor.chain().focus().toggleBold().run()],
    ["I", "Italic", "italic", () => editor.chain().focus().toggleItalic().run()],
    ["U", "Underline", "underline", () => editor.chain().focus().toggleUnderline().run()],
    null,
    ["H1", "Heading 1", "heading1", () => editor.chain().focus().toggleHeading({ level: 1 }).run()],
    ["H2", "Heading 2", "heading2", () => editor.chain().focus().toggleHeading({ level: 2 }).run()],
    ["¶", "Normal text", "paragraph", () => editor.chain().focus().setParagraph().run()],
    null,
    [BULLETS, "Bulleted list", "bulletList", () => editor.chain().focus().toggleBulletList().run()],
    [NUMBERS, "Numbered list", "orderedList", () => editor.chain().focus().toggleOrderedList().run()],
    null,
    ["Undo", "Undo", "", () => editor.chain().focus().undo().run()],
    ["Redo", "Redo", "", () => editor.chain().focus().redo().run()],
  ];
  const active = {
    bold: () => editor.isActive("bold"), italic: () => editor.isActive("italic"), underline: () => editor.isActive("underline"),
    heading1: () => editor.isActive("heading", { level: 1 }), heading2: () => editor.isActive("heading", { level: 2 }),
    paragraph: () => editor.isActive("paragraph"), bulletList: () => editor.isActive("bulletList"), orderedList: () => editor.isActive("orderedList"),
  };
  const toolbar = $("toolbar");
  const els = [];
  for (const item of buttons) {
    if (!item) { toolbar.append(el("span", "sep")); continue; }
    const [label, name, key, run] = item;
    const b = el("button", "plain");
    if (label.startsWith("<svg")) b.innerHTML = label; else b.textContent = label;
    b.type = "button";
    b.title = name;
    b.setAttribute("aria-label", name);
    if (key) b.setAttribute("aria-pressed", "false");
    b.addEventListener("mousedown", (e) => e.preventDefault()); // keep the selection in the editor
    b.addEventListener("click", run);
    toolbar.append(b);
    els.push([b, key]);
  }
  const refresh = () => els.forEach(([b, key]) => key && b.setAttribute("aria-pressed", String(!!active[key]())));
  editor.on("transaction", refresh);
}

// Textblocks of the editor with their normalised text.
function blocks(ed = editor) {
  const out = [];
  ed.state.doc.descendants((node, pos) => {
    if (node.isTextblock) out.push({ pos, size: node.content.size, text: norm(node.textContent) });
  });
  return out;
}

// The editor block for paragraph `index` of the checked text. With repeated identical paragraphs, the
// nth copy in the checked text maps to the nth copy in the editor.
function blockFor(index, list) {
  const paragraphs = data.newParagraphs;
  const text = norm(paragraphs[index]?.text ?? "");
  const nth = paragraphs.slice(0, index).filter((p) => norm(p.text) === text).length;
  return findBlock(text, list, nth);
}

function findBlock(target, list, nth = 0) {
  if (!target) return null;
  const exact = list.filter((b) => b.size && b.text === target);
  if (exact.length) return exact[nth] ?? exact[0];
  const want = words(target);
  let best = null;
  for (const b of list) {
    if (!b.size) continue;
    const have = words(b.text);
    let both = 0;
    for (const w of want) if (have.has(w)) both++;
    const score = both / (want.size + have.size - both || 1);
    if (score > (best?.score ?? 0.4)) best = { ...b, score };
  }
  return best;
}

// Document positions of `needle` inside a textblock, or null if the text is not there.
function findRange(b, needle, ed = editor) {
  const node = ed.state.doc.nodeAt(b.pos);
  const segs = [];
  let text = "";
  node.descendants((n, off) => {
    if (n.isText) { segs.push({ start: text.length, pos: b.pos + 1 + off, len: n.text.length }); text += n.text; }
  });
  const want = norm(needle ?? "").replace(/^["“'‘…]+|["”'’…]+$/g, "");
  const i = want ? text.toLowerCase().indexOf(want.toLowerCase()) : -1;
  if (i < 0) return null;
  const at = (k, end) => {
    const s = segs.find((s) => (end ? k > s.start && k <= s.start + s.len : k >= s.start && k < s.start + s.len));
    return s ? s.pos + (k - s.start) : null;
  };
  const from = at(i, false);
  const to = at(i + want.length, true);
  return from === null || to === null ? null : [from, to];
}

// ...or the whole block, for highlights that should still show when the exact phrase can't be found.
const rangeIn = (b, needle, ed = editor) => findRange(b, needle, ed) ?? [b.pos + 1, b.pos + 1 + b.size];

// Keep the anchors in step with the verdicts: a yellow mark on the paragraph of each open comment (and
// each open mistake), a green mark on the text that addressed each addressed comment.
// rebuild: the editor text is exactly what was just checked, so start from scratch. Otherwise only add or
// remove what the new statuses require, so anchors on paragraphs edited since the check survive.
function anchorAll({ rebuild = false } = {}) {
  // Issue positions must match the document as it is now: it may have changed since the last (debounced) check.
  refreshIssues();
  const { docComment, docEvidence } = editor.schema.marks;
  const tr = editor.state.tr;
  const keyOf = (m) => `${m.type === docComment ? "c" : "e"}:${m.attrs.cid}`;
  if (rebuild) {
    tr.removeMark(0, tr.doc.content.size, docComment);
    tr.removeMark(0, tr.doc.content.size, docEvidence);
  }

  // Every comment keeps its paragraph anchor, even once resolved (resolved ones are only hidden, see
  // syncResolvedStyle), so a comment reopened after the paragraph was edited still has its anchor.
  const wanted = new Set([
    ...data.verdicts.map((v) => `c:${v.commentId}`),
    ...data.verdicts.filter((v) => !isOpen(v)).map((v) => `e:${v.commentId}`),
    ...openIssues().map(({ key }) => `c:issue-${key}`),
  ]);
  // A mistake's mark must sit in the paragraph it is in now (the same mistake can move to another paragraph).
  const issueBlock = new Map(openIssues().map(({ issue, key }) => [`c:issue-${key}`, issue.block]));
  const misplaced = (k, pos) => {
    const b = issueBlock.get(k);
    return k.startsWith("c:issue-") && b && !(pos > b.pos && pos <= b.pos + b.size);
  };
  const have = new Set();
  tr.doc.descendants((node, pos) => {
    for (const m of node.marks) {
      if (m.type !== docComment && m.type !== docEvidence) continue;
      const k = keyOf(m);
      if (wanted.has(k) && !misplaced(k, pos)) have.add(k);
      else tr.removeMark(pos, pos + node.nodeSize, m);
    }
  });

  const list = blocks();
  for (const v of data.verdicts) {
    const needComment = !have.has(`c:${v.commentId}`);
    const needEvidence = !isOpen(v) && !have.has(`e:${v.commentId}`);
    if (!needComment && !needEvidence) continue;
    const b = blockFor(v.newParagraphIndex, list);
    if (!b) continue;
    if (needComment) tr.addMark(b.pos + 1, b.pos + 1 + b.size, docComment.create({ cid: v.commentId }));
    if (needEvidence) {
      const [from, to] = rangeIn(b, v.evidence);
      if (to > from) tr.addMark(from, to, docEvidence.create({ cid: v.commentId }));
    }
  }
  for (const { issue, key } of openIssues()) {
    if (have.has(`c:issue-${key}`)) continue;
    const b = issue.block; // current editor block, found when the issue was computed
    if (b) tr.addMark(b.pos + 1, b.pos + 1 + b.size, docComment.create({ cid: `issue-${key}` }));
  }
  tr.setMeta("addToHistory", false);
  editor.view.dispatch(tr);
  syncResolvedStyle();
}

// A comment's paragraph mark is coloured like its verdict: red when not addressed, yellow when partly
// addressed (other open comments and mistakes keep the default yellow). The shades come from the verdict's
// own dot colour, so they follow light and dark mode. Percentages: resting, hover/active, flash.
const MARK_MIX = { "hl-open": 24, "hl-hover": 42, "hl-flash": 58 };
const markColours = (status, level) => {
  const dot = `var(--${status}-dot)`;
  const fill = `color-mix(in oklch, ${dot} ${MARK_MIX[level]}%, transparent)`;
  return { fill, line: dot };
};
const statusOfKey = (key) => {
  if (key[0] !== "c") return null;
  const status = data.verdicts.find((v) => v.commentId === key.slice(2))?.status;
  return status === "not_addressed" || status === "partial" ? status : null;
};

// A resolved comment's paragraph mark stays in the document but is not drawn.
const resolvedStyle = document.head.appendChild(document.createElement("style"));
function syncResolvedStyle() {
  const sel = (v) => `[data-cid="${CSS.escape(v.commentId)}"]`;
  resolvedStyle.textContent = data.verdicts
    .map((v) => {
      if (!isOpen(v)) return `#editor ${sel(v)} { background: none; border-bottom: 0; }`;
      const status = statusOfKey(`c:${v.commentId}`);
      if (!status) return "";
      const { fill, line } = markColours(status, "hl-open");
      return `#editor ${sel(v)}, #origEditor ${sel(v)} { background: ${fill}; border-bottom-color: ${line}; }`;
    })
    .join("\n");
}

/* ---------- side column ---------- */

let placeQueued = false;
function schedulePlace() {
  if (placeQueued) return;
  placeQueued = true;
  requestAnimationFrame(() => { placeQueued = false; place(); });
}

// Line the cards up with the text they belong to, pushing down any that would overlap.
// Layout is read once and written once, so a keystroke costs one reflow however many cards there are.
function place() {
  const margin = $("margin");
  const flow = window.matchMedia("(max-width: 1000px)").matches;
  // Read the toolbar and window heights before any style write below: reading offsetHeight after a write
  // forces a layout of its own, and the measuring reads further down would then force a second one.
  const offset = flow ? 0 : stickyOffset();
  const viewport = window.innerHeight;
  margin.classList.toggle("flow", flow);
  // Cards follow the order of the text they belong to.
  const anchors = new Map([...margin.children].filter((c) => c._anchor).map((c) => [c, c._anchor()]));
  const cards = [...anchors.keys()].sort((a, b) => {
    const x = anchors.get(a), y = anchors.get(b);
    if (!x || !y) return x ? -1 : y ? 1 : 0;
    return x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
  // Move only cards that are out of order: moving a node blurs whatever is focused inside it, so
  // re-appending every card on each keystroke would knock the cursor out of an open reply box.
  const focused = margin.contains(document.activeElement) ? document.activeElement : null;
  const selection = focused && "selectionStart" in focused ? [focused.selectionStart, focused.selectionEnd, focused.selectionDirection] : null;
  const current = [...margin.children].filter((c) => anchors.has(c));
  if (cards.some((card, i) => current[i] !== card)) {
    margin.append(...cards);
    if (focused && document.activeElement !== focused) {
      focused.focus({ preventScroll: true });
      if (selection) focused.setSelectionRange(...selection);
    }
  }
  let more = margin.parentElement.querySelector(":scope > .more-above");
  if (activeKey && !cards.some((card) => card._key === activeKey && anchors.get(card))) {
    // Its card is gone (re-rendered under another key, for example once addressed) or lost its text.
    activeKey = null;
    activeSheet.textContent = "";
    for (const card of cards) card.classList.remove("active");
  }
  if (flow) {
    for (const card of cards) { card.style.position = ""; card.style.top = ""; }
    margin.style.height = "";
    more?.remove();
    return;
  }
  for (const card of cards) card.style.position = "absolute";
  // The active card is never taller than the room below the sticky toolbar (see .mcard.active). Set before
  // measuring, so its height below is the capped one.
  // Room is also kept for the "earlier comments" pill, which sticks just below the toolbar.
  margin.style.setProperty("--active-max", `${Math.max(160, viewport - offset - PILL_ROOM - 12)}px`);
  margin.parentElement.style.setProperty("--pill-top", `${offset - 6}px`);
  const top = margin.getBoundingClientRect().top;
  const measured = cards.map((card) => ({ card, at: anchors.get(card)?.getBoundingClientRect().top, height: card.offsetHeight }));
  // The active card (the one the author is working on) sits exactly level with its text, the others stack
  // around it (see stackCards).
  const activeIndex = measured.findIndex(({ card, at }) => card._key === activeKey && at !== undefined);
  const { tops, hidden, bottom } = stackCards(
    measured.map(({ at, height }) => ({ at: at === undefined ? undefined : at - top, height })),
    { activeIndex, gap: 8 },
  );
  measured.forEach(({ card }, i) => { card.style.top = `${tops[i]}px`; });
  margin.style.height = `${bottom}px`;
  // Cards pushed above the column's top are clipped; say so, with a way to bring them back.
  if (!hidden) return more?.remove();
  if (!more) {
    more = el("button", "plain more-above");
    more.type = "button";
    more.addEventListener("click", () => {
      setActive(null);
      const offset = stickyOffset();
      // The pill sits above the column (28px tall, 6px gap), so leave room for it under the toolbar.
      window.scrollBy({ top: margin.getBoundingClientRect().top - offset - 34, behavior: "smooth" });
    });
    margin.before(more);
  }
  more.textContent = `↑ ${hidden} earlier comment${hidden === 1 ? "" : "s"}`;
}

// How far below the top of the window content can start without hiding under the sticky toolbar.
function stickyOffset() {
  return $("toolbar").hidden ? 12 : 8 + toolbarHeight + 12;
}
// The toolbar's height, kept up to date by an observer (its callback runs after layout, so reading offsetHeight there
// is free). place() runs on every editor update and must not force a layout just to learn this number.
let toolbarHeight = 0;
// The pill sticks just below the toolbar, so it can be reached however far down the page the active card is;
// a card brought into view starts below it, never under it.
const PILL_ROOM = 34;
const revealOffset = () => stickyOffset() + ($("margin").parentElement.querySelector(":scope > .more-above") ? PILL_ROOM : 0);
new ResizeObserver(() => {
  const height = $("toolbar").offsetHeight;
  if (height === toolbarHeight) return;
  toolbarHeight = height;
  schedulePlace(); // the cards' room under the toolbar changed (it wrapped, or was shown after the other tab)
}).observe($("toolbar"));

// The comment the author is working on (clicked, tabbed into, replying to, or its text clicked). Its card is
// lined up with its text and its text stays highlighted, so both can be read together.
let activeKey = null;
function setActive(key, { reveal = false } = {}) {
  if (key !== activeKey) {
    activeKey = key;
    for (const card of $("margin").children) card.classList.toggle("active", !!key && card._key === key);
    activeSheet.textContent = key ? paint([key], "hl-hover") : "";
    place();
  }
  if (reveal && key) revealActive();
}

// Scroll only if the active card or the start of its text is out of view. The card is level with its text
// and never taller than the window (see .mcard.active), so one scroll shows both.
function revealActive() {
  const card = [...$("margin").children].find((c) => c._key === activeKey);
  const anchor = card?._anchor();
  if (!anchor) return;
  if ($("margin").classList.contains("flow")) return anchor.scrollIntoView({ block: "center", behavior: "smooth" });
  const offset = revealOffset();
  const at = anchor.getBoundingClientRect().top;
  if (at < offset || at + card.offsetHeight > window.innerHeight - 12) window.scrollBy({ top: at - offset, behavior: "smooth" });
}

// A card and its text are linked by a key: "c:<id>" for the paragraph a comment is attached to (and open
// mistakes, "c:issue-<n>"), "e:<id>" for the text that addressed a comment.
const markSelector = (key) => `[data-${key[0] === "c" ? "cid" : "eid"}="${CSS.escape(key.slice(2))}"]`;

// The editor owns its DOM and resets classes added to the highlighted spans, so highlights are styled
// through generated stylesheets instead (like syncResolvedStyle). Later sheets win ties: flash beats linked.
const sheet = () => document.head.appendChild(document.createElement("style"));
const linkedSheet = sheet();
const activeSheet = sheet();
const flashSheet = sheet();
const linked = new Set();

const paint = (keys, colour) =>
  [...keys]
    .map((key) => {
      const sel = markSelector(key);
      const status = statusOfKey(key);
      if (status) {
        const { fill, line } = markColours(status, colour);
        return `#editor ${sel}, #origEditor ${sel} { background: ${fill}; outline: 2px solid ${line}; outline-offset: 1px; border-radius: 2px; }`;
      }
      const token = `--${colour}-${key[0] === "c" ? "open" : "done"}`;
      return `#editor ${sel}, #origEditor ${sel} { background: var(${token}); outline: 2px solid var(${token}-line); outline-offset: 1px; border-radius: 2px; }`;
    })
    .join("\n");

// Hover shows which card belongs to which text: the card gets a ring, the text a stronger fill and an outline.
function setLinked(keys, on) {
  for (const key of keys) (on ? linked.add(key) : linked.delete(key));
  for (const card of $("margin").children) card.classList.toggle("linked", linked.has(card._key));
  linkedSheet.textContent = paint(linked, "hl-hover");
}

// Clicking a card scrolls to its text, which flashes a stronger colour for a moment.
function flash(key) {
  flashSheet.textContent = paint([key], "hl-flash");
  setTimeout(() => { flashSheet.textContent = ""; }, 1200);
}

// Card behaviour: hovering links it to its text; clicking (or moving focus into it) makes it the active
// card, lined up with its text, scrolling if needed, and flashes the text.
function linkCard(card, key) {
  card._key = key;
  // Set by a press inside this card, cleared by the next focus or click in it (see focusin below).
  let pressed = false;
  card.addEventListener("pointerdown", () => { pressed = true; }, true);
  card.classList.toggle("active", key === activeKey);
  card.addEventListener("mouseenter", () => setLinked(new Set([key]), true));
  card.addEventListener("mouseleave", () => setLinked(new Set([key]), false));
  // Capture phase: the card's buttons stop their clicks from bubbling, and the card must still become active.
  // On click, not pointerdown, so the card doesn't move away from under a button before the click lands.
  // The verdict menu is left alone: moving the card while its list is open would misplace the list.
  card.addEventListener("click", (e) => {
    pressed = false;
    if (e.target.closest("select")) return;
    if (!card._anchor()) return;
    setActive(key, { reveal: true });
    if (!e.target.closest("button, textarea, input, a")) flash(key);
  }, true);
  // Keyboard focus (Tab into the card, or a reply box focused from code). Focus from a click is left to
  // the click handler above, for the same reason. Buttons only match :focus-visible when focused by the
  // keyboard, so no state is needed for them; text fields always match it, so for those a press in this
  // card (the `pressed` flag) marks the focus as a click's.
  card.addEventListener("focusin", (e) => {
    const fromPointer = pressed && e.target.matches("textarea, input");
    pressed = false;
    if (fromPointer || !e.target.matches(":focus-visible")) return;
    if (card._anchor()) setActive(key, { reveal: true });
  });
}

// Clicking highlighted text makes its card active (the comment's card first if text has both); clicking
// anywhere else in the page except the comments and the toolbar lets the cards settle back.
document.addEventListener("pointerdown", (e) => {
  if (!data || e.target.closest?.("#margin, #toolbar")) return;
  const keys = [];
  for (let n = e.target; n && n.dataset && !n.matches?.(".ProseMirror"); n = n.parentElement) {
    if (n.dataset.cid) keys.push(`c:${n.dataset.cid}`);
    if (n.dataset.eid) keys.push(`e:${n.dataset.eid}`);
  }
  const cards = [...$("margin").children];
  const key = [...keys.filter((k) => k[0] === "c"), ...keys.filter((k) => k[0] === "e")].find((k) => cards.some((c) => c._key === k));
  setActive(key ?? null);
});
// Escape drops the active card only from outside the comment column and editor (typing in a reply box or closing a menu must not re-flow the cards).
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && activeKey && !e.defaultPrevented && !e.target.closest?.("#margin, .ProseMirror, select")) setActive(null); });

// The other way round: hovering highlighted text lights up the card(s) it belongs to. Overlapping
// highlights are nested spans, so every mark around the pointer counts.
let hoveredKeys = new Set();
function hoverFromText(e) {
  const keys = new Set();
  for (let n = e.target; n && n.dataset && !n.matches?.(".ProseMirror"); n = n.parentElement) {
    // a resolved comment's paragraph mark is not drawn, so it is not a highlight to link
    if (n.dataset.cid && !data.verdicts.some((v) => v.commentId === n.dataset.cid && !isOpen(v))) keys.add(`c:${n.dataset.cid}`);
    if (n.dataset.eid) keys.add(`e:${n.dataset.eid}`);
  }
  if (keys.size === hoveredKeys.size && [...keys].every((k) => hoveredKeys.has(k))) return;
  setLinked(hoveredKeys, false);
  hoveredKeys = keys;
  setLinked(keys, true);
}
for (const id of ["editor", "origEditor"]) {
  $(id).addEventListener("mouseover", hoverFromText);
  $(id).addEventListener("mouseleave", () => { setLinked(hoveredKeys, false); hoveredKeys = new Set(); });
}

function renderSide() {
  const margin = $("margin");
  margin.replaceChildren();
  hoveredKeys = new Set();
  linked.clear();
  linkedSheet.textContent = "";
  const showDone = $("showDone").checked;
  $("editor").classList.toggle("hide-done", !showDone);

  for (const v of data.verdicts) {
    const open = isOpen(v);
    if (!open && !showDone) continue;
    const attr = open ? "data-cid" : "data-eid";
    const anchorSel = `[${attr}="${CSS.escape(v.commentId)}"]`;
    const c = comment(v);
    const card = el("article", `mcard${open ? "" : " done"}`);
    card._anchor = () => $("editor").querySelector(anchorSel);
    const select = el("select", `vsel ${v.status}`);
    for (const st of ORDER) select.append(new Option(LABELS[st], st, false, st === v.status));
    select.title = "Override the verdict";
    select.setAttribute("aria-label", `Verdict for the comment by ${c.author ?? "Unknown"}`);
    select.addEventListener("click", (e) => e.stopPropagation());
    select.addEventListener("change", () => setStatus(v, select.value));
    const head = el("div", "head");
    head.append(el("span", "who", c.author ?? "Unknown"), select);
    card.append(head, el("p", null, c.text));
    const why = el("div", "why");
    if (v.unjudged) why.append(el("p", "unjudged", "Not judged: the checker gave no answer for this comment"));
    if (!open && v.evidence) why.append(el("p", "by", `Addressed by “${v.evidence}”`));
    // One paragraph per line of the reason; Jev's probabilities (a line starting "Jev:") are set apart in a muted style.
    for (const line of v.reason.split("\n").filter(Boolean)) why.append(el("p", line.startsWith("Jev: ") ? "jev" : null, line));
    if (open && v.suggestion) {
      // The advice, then the exact wording that "Use suggested edit" would put in the document.
      const box = el("div", "suggestion");
      box.append(el("p", null, `Suggested edit: ${v.suggestion}`));
      if (v.edit) box.append(el("p", null, describeEdit(v.edit)));
      why.append(box);
    }
    if (open && v.evidence) why.append(el("p", "anchor", `In the new version: ${v.evidence}`));
    card.append(why);
    if (!card._anchor()) {
      card.classList.add("lost");
      why.append(el("p", "meta", open ? "The text this comment was attached to is no longer in the document." : "The text that addressed this comment is no longer in the document."));
    }
    if (!open && !v.evidence && replies.has(v.commentId)) why.prepend(el("p", "by", "Addressed by your reply"));
    // The author's reply stays visible and editable after the comment counts as addressed (for example
    // because the judge accepted it): it is the explanation the reviewer reads in the download.
    const reply = replies.get(v.commentId);
    if (reply && !replyEditing.has(v.commentId)) {
      const bubble = el("div", "reply");
      bubble.append(el("strong", null, "You replied: "), document.createTextNode(reply));
      card.append(bubble);
    }
    if (replyEditing.has(v.commentId)) card.append(replyForm(v));
    const replyBtn = el("button", "plain", reply ? "Edit reply" : "Reply to comment");
    replyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      replyEditing.add(v.commentId);
      focusReplyFor = v.commentId;
      renderSide();
    });
    if (!open && reply && !replyEditing.has(v.commentId)) {
      const actions = el("div", "actions");
      actions.append(replyBtn);
      card.append(actions);
    }
    if (open) {
      const actions = el("div", "actions");
      const use = el("button", "", "Use suggested edit");
      use.disabled = !v.edit;
      use.title = v.edit ? "Put the suggested wording into the document" : "This suggestion is advice, not exact wording, so there is no edit to apply";
      const note = el("p", "meta edit-note");
      note.hidden = true;
      use.addEventListener("click", (e) => {
        e.stopPropagation();
        const problem = applyEdit(v);
        if (problem) { note.textContent = problem; note.hidden = false; schedulePlace(); }
      });
      actions.append(use);
      if (!replyEditing.has(v.commentId)) actions.append(replyBtn); // the open box has its own Save and Cancel
      card.append(actions, note);
    }
    linkCard(card, `${open ? "c" : "e"}:${v.commentId}`);
    margin.append(card);
  }
  for (const { issue, key } of openIssues()) {
    const sel = `[data-cid="issue-${key}"]`;
    const card = el("article", "mcard issue");
    card._anchor = () => $("editor").querySelector(sel);
    const head = el("div", "head");
    head.append(el("span", "who", "Check this edit"), el("span", "badge partial", issue.kind === "placeholder" ? "Not filled in" : "Doesn't add up"));
    card.append(head, el("p", null, issue.message), el("p", "suggestion", `Suggested edit: ${issue.suggestion}`));
    const actions = el("div", "actions");
    const dismiss = el("button", "plain", "Dismiss");
    dismiss.addEventListener("click", (e) => { e.stopPropagation(); dismissed.add(issue.message); anchorAll(); renderSummary(); renderSide(); });
    actions.append(dismiss);
    card.append(actions);
    linkCard(card, `c:issue-${key}`);
    margin.append(card);
  }
  if (!margin.children.length) margin.append(el("p", "meta", "No comments to show."));
  place();
  if (focusReplyFor) {
    // No focus scroll: it would jump to the box alone; the card and its text are brought into view together.
    const area = margin.querySelector(`textarea[data-cid="${CSS.escape(focusReplyFor)}"]`);
    focusReplyFor = null;
    if (area) {
      area.focus({ preventScroll: true });
      revealActive();
      // A long active card scrolls inside itself: show the reply box, at its bottom.
      const card = area.closest(".mcard");
      const box = area.closest(".replybox") ?? area;
      const over = box.getBoundingClientRect().bottom - card.getBoundingClientRect().bottom;
      if (over > 0) card.scrollTop += over + 12;
    }
  }
}

// The box where the author explains why a comment was not addressed.
function replyForm(v) {
  const id = v.commentId;
  const form = el("form", "replybox");
  const label = el("label", null, "Your reply to the reviewer: why this hasn't been addressed");
  const area = el("textarea");
  area.rows = 3;
  area.dataset.cid = id;
  area.value = drafts.get(id) ?? replies.get(id) ?? "";
  area.placeholder = "e.g. Costs stay confidential until the board approves them.";
  area.addEventListener("input", () => { drafts.set(id, area.value); schedulePlace(); });
  area.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) form.requestSubmit(); });
  label.append(area);
  const save = el("button", "", "Save reply");
  save.type = "submit";
  const cancel = el("button", "plain", "Cancel");
  cancel.type = "button";
  const close = () => { drafts.delete(id); replyEditing.delete(id); renderSide(); };
  cancel.addEventListener("click", close);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = area.value.trim();
    if (text) replies.set(id, text); else replies.delete(id);
    close();
  });
  form.addEventListener("click", (e) => e.stopPropagation());
  const row = el("div", "actions");
  row.append(save, cancel);
  form.append(label, row);
  return form;
}

function renderSummary() {
  const summary = $("summary");
  summary.replaceChildren();
  for (const st of ORDER) {
    const n = data.verdicts.filter((v) => v.status === st && !v.unjudged).length;
    if (n) summary.append(el("span", `badge ${st}`, `${n} ${LABELS[st]}`));
  }
  const unjudged = data.verdicts.filter((v) => v.unjudged).length;
  if (unjudged) summary.append(el("span", "badge not_addressed", `${unjudged} not judged`));
  const problems = openIssues().length;
  if (problems) summary.append(el("span", "badge partial", `${problems} mistake${problems === 1 ? "" : "s"} in the new text`));
  const tally = {};
  for (const v of data.verdicts) {
    const a = comment(v).author ?? "Unknown";
    tally[a] ??= { done: 0, total: 0 };
    tally[a].total++;
    if (!isOpen(v)) tally[a].done++;
  }
  $("byReviewer").textContent = Object.entries(tally).map(([a, t]) => `${a}: ${t.done} of ${t.total} addressed`).join(" · ");
  const n = openComments().length; // exactly what the download will contain
  $("download").textContent = `Download .docx${n ? ` with ${n} comment${n === 1 ? "" : "s"}` : ""}`;
}

// The author's justifications, by comment id; sent with a re-check and put in the download.
const replies = new Map();
const drafts = new Map(); // unsent text in an open reply box
const replyEditing = new Set(); // comment ids whose reply box is open
let focusReplyFor = null;

// Verdicts the user changed by hand, by comment id. They survive a re-check.
const overrides = new Map();

// The editor block that carries a comment's yellow mark, as { pos, size }.
function commentBlock(cid) {
  let found = null;
  editor.state.doc.descendants((node, pos) => {
    if (found) return false;
    if (node.isText && node.marks.some((m) => m.type.name === "docComment" && m.attrs.cid === cid)) {
      const $pos = editor.state.doc.resolve(pos);
      found = { pos: $pos.before(), size: $pos.parent.content.size };
      return false;
    }
  });
  return found;
}

// "Use suggested edit": put the suggested wording into the document, green like any text that addresses a
// comment, and count the comment as addressed (a re-check will confirm). Returns a message if it can't.
function applyEdit(v) {
  const { find } = v.edit;
  let { replace } = v.edit;
  const cid = v.commentId;
  const { docEvidence } = editor.schema.marks;
  const block = commentBlock(cid) ?? blockFor(v.newParagraphIndex, blocks());
  if (!block) return "The text this comment was attached to is no longer in the document.";
  const tr = editor.state.tr;
  let from;
  if (find) {
    // the phrase to replace: in the comment's paragraph first, else anywhere in the document
    let target = findRange(block, find);
    if (!target) for (const other of blocks()) if ((target = other.size ? findRange(other, find) : null)) break;
    if (!target) return "The text to change is no longer in the document.";
    from = target[0];
    // Fit the wording to the punctuation around it (no "fencing.." when both end the sentence); it may come out
    // empty, when the edit removes the phrase.
    const { doc } = editor.state;
    const blockOf = (pos) => { const $p = doc.resolve(pos); return [$p.start(), $p.end()]; };
    const [start, end] = blockOf(target[0]);
    replace = fitReplacement(replace, doc.textBetween(Math.max(start, target[0] - 1), target[0]), doc.textBetween(target[1], Math.min(end, target[1] + 1)));
    // The reviewer's comment stays on the text they commented on, even if the edit lands in another paragraph.
    if (replace) tr.insertText(replace, target[0], target[1]);
    else tr.delete(target[0], target[1]);
  } else {
    const after = block.pos + block.size + 2; // just past the paragraph
    tr.insert(after, editor.schema.nodes.paragraph.create(null, editor.schema.text(replace)));
    from = after + 1;
  }
  if (replace) tr.addMark(from, from + replace.length, docEvidence.create({ cid }));
  editor.view.dispatch(tr);

  const blanks = [...new Set(replace.match(/\$[A-Z]\b|\[[^\]]+\]/g) ?? [])];
  // Placeholders left in the text mean it is not addressed yet; a re-check judges the finished wording.
  v.status = blanks.length ? "partial" : "addressed";
  v.evidence = replace;
  v.reason = blanks.length
    ? `You applied the suggested edit, but it still has placeholders (${blanks.join(", ")}). Replace them with real values; the page checks that they are filled in and add up. Then re-check.`
    : "You applied the suggested edit. Re-check to confirm it addresses the comment.";
  v.suggestion = "";
  v.edit = null;
  anchorAll(); // the green mark belongs only to an addressed comment
  renderSummary();
  renderSide();
  return null;
}

function setStatus(v, status) {
  v.status = status;
  v.unjudged = false; // choosing a verdict by hand is a judgement

  overrides.set(v.commentId, status);
  anchorAll();
  renderSummary();
  renderSide();
}

/* ---------- tabs: editable revised version / original ---------- */

// The old version on a page like the revised one, each reviewer comment on the text it was attached to.
function renderOriginal() {
  origEditor ??= new Editor({ element: $("origEditor"), extensions: extensions(), content: "", editable: false });
  if (origShown !== oldHtml) {
    origEditor.commands.setContent(oldHtml, { emitUpdate: false });
    origShown = oldHtml;
    const type = origEditor.schema.marks.docComment;
    const tr = origEditor.state.tr;
    const list = blocks(origEditor);
    for (const c of data.comments) {
      const needle = norm(c.anchorText);
      const b = list.find((x) => x.size && needle && x.text.includes(needle)) ?? findBlock(needle, list);
      if (!b) continue;
      const [from, to] = rangeIn(b, c.anchorText, origEditor);
      if (to > from) tr.addMark(from, to, type.create({ cid: c.id }));
    }
    origEditor.view.dispatch(tr);
  }

  const margin = $("margin");
  margin.replaceChildren();
  for (const c of data.comments) {
    const v = data.verdicts.find((x) => x.commentId === c.id);
    const sel = `[data-cid="${CSS.escape(c.id)}"]`;
    const card = el("article", "mcard orig");
    card._anchor = () => $("origEditor").querySelector(sel);
    const head = el("div", "head");
    head.append(el("span", "who", c.author ?? "Unknown"));
    if (v) head.append(el("span", `badge ${v.status}`, LABELS[v.status]));
    card.append(head, el("p", null, c.text));
    linkCard(card, `c:${c.id}`);
    margin.append(card);
  }
  if (!margin.children.length) margin.append(el("p", "meta", "The original has no comments."));
  place();
}

const TABS = ["revised", "original"];
const tabButton = (which) => $(which === "revised" ? "tabRevised" : "tabOriginal");

function showTab(which) {
  tab = which;
  for (const t of TABS) {
    tabButton(t).setAttribute("aria-selected", String(t === which));
    tabButton(t).tabIndex = t === which ? 0 : -1; // one tab stop; arrow keys move between tabs
  }
  $("paper").hidden = which !== "revised";
  $("toolbar").hidden = which !== "revised";
  $("origPaper").hidden = which !== "original";
  $("recheck").hidden = which !== "revised";
  $("showDoneLabel").hidden = which !== "revised";
  if (which === "revised") return renderSide();
  renderOriginal();
}

/* ---------- talking to the server ---------- */

const post = async (url, body) => {
  const res = await fetch(url, { method: "POST", body });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Request failed (${res.status})`);
  return res;
};

// Comments to put in the download: the open ones, plus addressed ones the author replied to, so the
// reviewer still reads the author's justification (for example one the judge accepted).
function openComments() {
  return data.verdicts.filter((v) => isOpen(v) || replies.has(v.commentId)).map((v) => {
    const c = comment(v);
    const label = REPLY_LABELS[v.status] ?? LABELS[v.status];
    // After a hand-picked verdict the reason is still the checker's, written for its own verdict: say so.
    const reply = [overrides.get(v.commentId) === v.status ? `${label} (verdict set by the author). The checker's note: ${v.reason}` : `${label}: ${v.reason}`];
    if (isOpen(v) && v.suggestion) reply.push(`Suggested edit: ${v.suggestion}`);
    if (isOpen(v) && v.edit) reply.push(describeEdit(v.edit));
    return { id: v.commentId, author: c.author, date: c.date, text: c.text, replyText: reply.join("\n"), authorReply: replies.get(v.commentId) };
  });
}

async function editorDocx(comments) {
  const res = await post("/api/docx", new Blob([JSON.stringify({ doc: editor.getJSON(), comments })], { type: "application/json" }));
  return res.blob();
}

function busy(button, label, fn) {
  return async () => {
    const was = button.textContent;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.textContent = label;
    try { await fn(); } catch (err) { showError(err.message); }
    finally { button.disabled = false; button.removeAttribute("aria-busy"); button.textContent = was; renderSummary(); }
  };
}

function showResult(first) {
  $("status").replaceChildren();
  if (data.mode === "claude-cli")
    $("status").append(el("p", "notice", "Judged by Claude Code on this computer (a local stopgap, one call for the whole document). Add OPENCODE_API_KEY to .env to use the app's own agent."));
  if (data.mode === "jev" || data.mode === "jev-hybrid")
    $("status").append(el("p", "notice", data.mode === "jev"
      ? "Experiment: the status of each comment was decided by Jev (COMMENT_CHECK_ENGINE=jev). Jev writes no text, so there are no \"Addressed by\" phrases, reasons beyond its probabilities, or suggested edits."
      : "Experiment: the status of each comment was decided by Jev; the agent wrote the explanations and suggested edits for comments that are not addressed (COMMENT_CHECK_ENGINE=jev-hybrid)."));
  if (data.mode === "offline")
    $("status").append(el("p", "notice", "Offline mode (COMMENT_CHECK_OFFLINE=1): a simple word-matching check ran instead of the AI agent. Verdicts are rougher and suggestions generic. Remove that setting from .env to use the agent."));
  const unjudged = data.verdicts.filter((v) => v.unjudged).length;
  if (unjudged) {
    const alert = el("p", "alert", `${unjudged} comment${unjudged === 1 ? "" : "s"} could not be judged, even after trying again. ${unjudged === 1 ? "It is" : "They are"} marked "Not judged": click "Re-check my edits" to try again, or choose a verdict yourself.`);
    alert.setAttribute("role", "alert");
    $("status").append(alert);
  }
  $("app").hidden = false;
  document.body.classList.add("has-result");
  if (!editor) makeEditor();
  if (first) {
    editor.commands.setContent(data.html, { emitUpdate: false });
    oldHtml = data.oldHtml;
    dismissed.clear();
    overrides.clear();
    replies.clear();
    drafts.clear();
    replyEditing.clear();
  }
  // Comment ids (so keys) restart for every document, so a stale active key could light up an unrelated card.
  activeKey = null;
  activeSheet.textContent = "";
  for (const card of $("margin").children) card.classList.remove("active");
  anchorAll({ rebuild: true }); // also refreshes the mistakes from the editor's text, so they match what the author sees
  renderSummary();
  showTab("revised");
}

const showError = (message) => {
  const alert = el("p", "alert", `Error: ${message}`);
  alert.setAttribute("role", "alert");
  $("status").replaceChildren(alert);
};

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const button = form.querySelector("button");
  button.disabled = true;
  const busyNote = el("p", "busy");
  busyNote.append(el("span", "spinner"), document.createTextNode("Checking…"));
  $("status").replaceChildren(busyNote);
  button.setAttribute("aria-busy", "true");
  try {
    oldFile = form.elements.old.files[0];
    data = await (await post("/api/check", new FormData(form))).json();
    showResult(true);
  } catch (err) {
    showError(err.message);
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
});

$("showDone").addEventListener("change", () => { renderSide(); });
$("tabRevised").addEventListener("click", () => showTab("revised"));
$("tabOriginal").addEventListener("click", () => showTab("original"));
// Arrow keys, Home and End move between the tabs, as in a standard tab list.
const TAB_KEYS = {
  ArrowRight: () => (TABS.indexOf(tab) + 1) % TABS.length,
  ArrowLeft: () => (TABS.indexOf(tab) + TABS.length - 1) % TABS.length,
  Home: () => 0,
  End: () => TABS.length - 1,
};
$("tabRevised").parentElement.addEventListener("keydown", (e) => {
  const pick = TAB_KEYS[e.key];
  if (!pick) return;
  e.preventDefault();
  const which = TABS[pick()];
  showTab(which);
  tabButton(which).focus();
});
window.addEventListener("resize", schedulePlace);

// Check the edited text against the original comments, without leaving the editor.
$("recheck").addEventListener("click", busy($("recheck"), "Checking…", async () => {
  const body = new FormData();
  body.append("old", oldFile);
  body.append("new", await editorDocx([]), "edited.docx");
  body.append("replies", JSON.stringify(Object.fromEntries(replies)));
  data = await (await post("/api/check?html=0", body)).json();
  let kept = 0;
  for (const v of data.verdicts) {
    // a verdict chosen by hand is a judgement, even if the engine could not judge the comment this time
    if (overrides.has(v.commentId)) { v.status = overrides.get(v.commentId); v.unjudged = false; kept++; }
  }
  showResult(false);
  if (kept) $("status").append(el("p", "notice", `Kept your changes to ${kept} verdict${kept === 1 ? "" : "s"}. Change them in the dropdown to see the new result.`));
}));

$("download").addEventListener("click", busy($("download"), "Preparing…", async () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await editorDocx(openComments()));
  a.download = "revised-with-open-comments.docx";
  a.click();
  URL.revokeObjectURL(a.href);
}));

/* ---------- drag-and-drop upload ---------- */

const form = $("form");
const zones = [...document.querySelectorAll(".drop")];
const isDocx = (f) => /\.docx$/i.test(f.name);
const size = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function refreshZones() {
  for (const z of zones) {
    const file = z.querySelector("input").files[0];
    z.classList.toggle("filled", !!file);
    const label = z.querySelector(".file");
    label.classList.remove("bad");
    label.textContent = file ? `${file.name} · ${size(file.size)}` : "";
  }
  $("checkBtn").disabled = !zones.every((z) => z.querySelector("input").files.length);
}

function setFile(zone, file) {
  const dt = new DataTransfer();
  dt.items.add(file);
  zone.querySelector("input").files = dt.files;
}

function complain(zone, message) {
  const label = zone.querySelector(".file");
  label.textContent = message;
  label.classList.add("bad");
}

function drop(zone, files) {
  const docs = files.filter(isDocx);
  if (!docs.length) return complain(zone, "Only .docx Word files, please.");
  if (docs.length >= 2) {
    // Two files dropped at once: the one named like a revision is the new version.
    const [a, b] = docs;
    const aNew = /new|revis|v2|final|edit/i.test(a.name) && !/new|revis|v2|final|edit/i.test(b.name);
    setFile(zones[0], aNew ? b : a);
    setFile(zones[1], aNew ? a : b);
  } else setFile(zone, docs[0]);
  refreshZones();
}

for (const zone of zones) {
  zone.querySelector("input").addEventListener("change", refreshZones);
  zone.addEventListener("dragenter", (e) => { e.preventDefault(); zone.classList.add("over"); });
  zone.addEventListener("dragover", (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; zone.classList.add("over"); });
  zone.addEventListener("dragleave", (e) => { if (!zone.contains(e.relatedTarget)) zone.classList.remove("over"); });
  zone.addEventListener("drop", (e) => { e.preventDefault(); zone.classList.remove("over"); drop(zone, [...e.dataTransfer.files]); });
}
// A file dropped beside a zone should not make the browser open it.
for (const type of ["dragover", "drop"]) window.addEventListener(type, (e) => e.preventDefault());
refreshZones();
