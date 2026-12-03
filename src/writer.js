// Turns the editor's document (TipTap/ProseMirror JSON) into a .docx, re-inserting the open
// comments as native Word comments: the reviewer's original plus a reply from comment-check.
import {
  AlignmentType, CommentRangeEnd, CommentRangeStart, CommentReference, Document, ExternalHyperlink, HeadingLevel,
  LevelFormat, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType, BorderStyle,
} from "docx";

const HEADINGS = [null, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
const LEVELS = 6;
const levels = (format) =>
  Array.from({ length: LEVELS }, (_, level) => ({
    level, format, text: format === LevelFormat.BULLET ? "•" : `%${level + 1}.`, alignment: AlignmentType.LEFT,
    style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
  }));

/**
 * @param {object} doc  ProseMirror JSON ({ type: "doc", content: [...] })
 * @param {{ id: string, author: string, date: string, text: string, replyText: string, authorReply?: string }[]} comments  open comments to attach
 */
export async function writeDocx(doc, comments = []) {
  // Each open comment becomes up to three Word comments on the same text: the reviewer's, comment-check's
  // reply, and the author's own reply if there is one.
  let nextId = 0;
  const byCid = new Map(
    comments.map((c) => {
      const ids = [nextId++, nextId++];
      if (c.authorReply) ids.push(nextId++);
      return [String(c.id), { c, ids }];
    }),
  );
  const used = new Set(); // cids that actually have an anchor left in the edited text
  let listInstance = 0;

  // Each Word comment id may have exactly one range in the file, so a comment's range opens at the first
  // text node carrying its mark and closes at the last, even when the mark spans several paragraphs or is
  // interrupted (a split paragraph, pasted text, an edit applied elsewhere).
  const cidsOf = (node) => (node.marks ?? []).filter((m) => m.type === "docComment" && byCid.has(String(m.attrs?.cid))).map((m) => String(m.attrs.cid));
  const first = new Map();
  const last = new Map();
  (function scan(node) {
    for (const cid of cidsOf(node)) {
      if (!first.has(cid)) first.set(cid, node);
      last.set(cid, node);
    }
    for (const child of node.content ?? []) scan(child);
  })(doc);
  // Open comments whose text is gone are kept as point comments at the start of the document, not dropped.
  // `lost` is fixed here; `unplaced` is the queue of them still to be written into a paragraph.
  const lost = new Set([...byCid.keys()].filter((cid) => !first.has(cid)));
  let unplaced = [...lost];

  function runsFor(node) {
    const marks = node.marks ?? [];
    const opts = { text: node.text, bold: marks.some((m) => m.type === "bold"), italics: marks.some((m) => m.type === "italic"),
      underline: marks.some((m) => m.type === "underline") ? {} : undefined, strike: marks.some((m) => m.type === "strike"),
      font: marks.some((m) => m.type === "code") ? "Courier New" : undefined };
    const link = marks.find((m) => m.type === "link");
    const run = new TextRun(opts);
    return link?.attrs?.href ? new ExternalHyperlink({ link: link.attrs.href, children: [new TextRun({ ...opts, style: "Hyperlink" })] }) : run;
  }

  const open = (out, cid) => { used.add(cid); for (const id of byCid.get(cid).ids) out.push(new CommentRangeStart(id)); };
  const close = (out, cid) => { for (const id of byCid.get(cid).ids) out.push(new CommentRangeEnd(id), new TextRun({ children: [new CommentReference(id)] })); };
  // A comment's range opens at its first anchor node and closes at its last, whichever paragraph each is in.
  const openAt = (out, node) => { for (const cid of cidsOf(node)) if (first.get(cid) === node) open(out, cid); };
  const closeAt = (out, node) => { for (const cid of cidsOf(node)) if (last.get(cid) === node) close(out, cid); };
  const placeLost = (out) => { for (const cid of unplaced) { open(out, cid); close(out, cid); } unplaced = []; };

  // Inline content of a textblock.
  function inline(content = []) {
    const out = [];
    placeLost(out);
    for (const node of content) {
      openAt(out, node);
      if (node.type === "text") out.push(runsFor(node));
      else if (node.type === "hardBreak") out.push(new TextRun({ break: 1 }));
      closeAt(out, node);
    }
    return out;
  }

  // A code block is one paragraph per line, in a monospace font. Comment anchors work as in any other text.
  function codeLines(node) {
    const paragraphs = [];
    let line = [];
    placeLost(line);
    for (const child of node.content ?? []) {
      openAt(line, child);
      (child.text ?? "").split("\n").forEach((part, i) => {
        if (i) { paragraphs.push(new Paragraph({ children: line })); line = []; }
        line.push(new TextRun({ text: part, font: "Courier New" }));
      });
      closeAt(line, child);
    }
    paragraphs.push(new Paragraph({ children: line }));
    return paragraphs;
  }

  const cellBlocks = (cell) => {
    const blocks = (cell.content ?? []).flatMap((n) => block(n, {}));
    return blocks.length ? blocks : [new Paragraph({})];
  };

  function block(node, ctx = {}) {
    switch (node.type) {
      case "paragraph":
        return [new Paragraph({ children: inline(node.content), numbering: ctx.numbering, indent: ctx.indent })];
      case "heading":
        return [new Paragraph({ heading: HEADINGS[node.attrs?.level] ?? HeadingLevel.HEADING_1, children: inline(node.content) })];
      case "codeBlock":
        return codeLines(node);
      case "blockquote":
        return (node.content ?? []).flatMap((n) => block(n, { ...ctx, indent: { left: 720 } }));
      case "horizontalRule":
        return [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "999999", space: 1 } }, children: [] })];
      case "bulletList":
      case "orderedList": {
        const reference = node.type === "bulletList" ? "bullets" : "numbers";
        const instance = ++listInstance;
        const level = Math.min((ctx.level ?? -1) + 1, LEVELS - 1);
        return (node.content ?? []).flatMap((item) =>
          (item.content ?? []).flatMap((child) =>
            child.type === "bulletList" || child.type === "orderedList"
              ? block(child, { ...ctx, level })
              : block(child, { ...ctx, numbering: { reference, level, instance } }),
          ),
        );
      }
      case "table":
        return [new Table({ width: { size: 100, type: WidthType.PERCENTAGE },
          rows: (node.content ?? []).map((row) => new TableRow({
            children: (row.content ?? []).map((cell) => new TableCell({
              children: cellBlocks(cell),
              columnSpan: cell.attrs?.colspan > 1 ? cell.attrs.colspan : undefined,
            })),
          })) })];
      default:
        return (node.content ?? []).flatMap((n) => block(n, ctx));
    }
  }

  const children = (doc.content ?? []).flatMap((n) => block(n));
  if (unplaced.length) children.unshift(new Paragraph({ children: inline([]) })); // no paragraph to put them on
  const attached = [...byCid].filter(([cid]) => used.has(cid));
  const LOST_NOTE = "(The text this comment was attached to is no longer in the document.)";

  const document = new Document({
    comments: {
      children: attached.flatMap(([cid, { c, ids }]) => {
        const paragraphs = (text) => String(text).split("\n").map((t) => new Paragraph({ children: [new TextRun(t)] }));
        const reply = lost.has(cid) ? `${c.replyText}\n${LOST_NOTE}` : c.replyText;
        const out = [
          { id: ids[0], author: c.author || "Reviewer", date: c.date ? new Date(c.date) : new Date(), children: paragraphs(c.text) },
          { id: ids[1], author: "comment-check", date: new Date(), children: paragraphs(reply) },
        ];
        if (ids[2] !== undefined) out.push({ id: ids[2], author: "Author", date: new Date(), children: paragraphs(c.authorReply) });
        return out;
      }),
    },
    numbering: { config: [{ reference: "bullets", levels: levels(LevelFormat.BULLET) }, { reference: "numbers", levels: levels(LevelFormat.DECIMAL) }] },
    sections: [{ children: children.length ? children : [new Paragraph({})] }],
  });
  return Packer.toBuffer(document);
}
