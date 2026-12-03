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

  function runsFor(node) {
    const marks = node.marks ?? [];
    const opts = { text: node.text, bold: marks.some((m) => m.type === "bold"), italics: marks.some((m) => m.type === "italic"),
      underline: marks.some((m) => m.type === "underline") ? {} : undefined, strike: marks.some((m) => m.type === "strike"),
      font: marks.some((m) => m.type === "code") ? "Courier New" : undefined };
    const link = marks.find((m) => m.type === "link");
    const run = new TextRun(opts);
    return link?.attrs?.href ? new ExternalHyperlink({ link: link.attrs.href, children: [new TextRun({ ...opts, style: "Hyperlink" })] }) : run;
  }

  // Inline content of a textblock, with comment ranges opened and closed as the anchor marks come and go.
  function inline(content = []) {
    const out = [];
    let open = new Set();
    const close = (cid) => { for (const id of byCid.get(cid).ids) out.push(new CommentRangeEnd(id), new TextRun({ children: [new CommentReference(id)] })); };
    for (const node of content) {
      const here = new Set((node.marks ?? []).filter((m) => m.type === "docComment" && byCid.has(String(m.attrs?.cid))).map((m) => String(m.attrs.cid)));
      for (const cid of open) if (!here.has(cid)) close(cid);
      for (const cid of here) if (!open.has(cid)) { used.add(cid); for (const id of byCid.get(cid).ids) out.push(new CommentRangeStart(id)); }
      open = here;
      if (node.type === "text") out.push(runsFor(node));
      else if (node.type === "hardBreak") out.push(new TextRun({ break: 1 }));
    }
    for (const cid of open) close(cid);
    return out;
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
        return (node.content?.[0]?.text ?? "").split("\n").map((line) => new Paragraph({ children: [new TextRun({ text: line, font: "Courier New" })] }));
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
  const attached = [...byCid].filter(([cid]) => used.has(cid));

  const document = new Document({
    comments: {
      children: attached.flatMap(([, { c, ids }]) => {
        const paragraphs = (text) => String(text).split("\n").map((t) => new Paragraph({ children: [new TextRun(t)] }));
        const out = [
          { id: ids[0], author: c.author || "Reviewer", date: c.date ? new Date(c.date) : new Date(), children: paragraphs(c.text) },
          { id: ids[1], author: "comment-check", date: new Date(), children: paragraphs(c.replyText) },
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
