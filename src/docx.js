// Reads a .docx (a zip of XML files) and returns its paragraphs and native Word comments,
// including the document text each comment is anchored to.
import JSZip from "jszip";

const decode = (s) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

// Concatenated text of every <w:t> run in an XML fragment.
function runText(xml) {
  return [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => decode(m[1])).join("");
}

const attr = (attrs, name) => attrs.match(new RegExp(`w:${name}="([^"]*)"`))?.[1] ?? "";

function parseParagraphs(documentXml) {
  const paragraphs = [];
  for (const m of documentXml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const style = m[0].match(/<w:pStyle w:val="([^"]*)"/)?.[1] ?? "Normal";
    paragraphs.push({ index: paragraphs.length, style, text: runText(m[0]), offset: m.index });
  }
  return paragraphs;
}

function parseComments(commentsXml, documentXml, paragraphs) {
  const comments = [];
  for (const m of commentsXml.matchAll(/<w:comment\s([^>]*)>([\s\S]*?)<\/w:comment>/g)) {
    const id = attr(m[1], "id");
    const text = [...m[2].matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((p) => runText(p[0])).join("\n");

    // Text between commentRangeStart and commentRangeEnd with the same id.
    const start = documentXml.search(new RegExp(`<w:commentRangeStart w:id="${id}"\\s*/>`));
    const end = documentXml.search(new RegExp(`<w:commentRangeEnd w:id="${id}"\\s*/>`));
    const anchorText = start >= 0 && end > start ? runText(documentXml.slice(start, end)) : "";
    const paragraphIndex = start >= 0 ? paragraphs.findLastIndex((p) => p.offset <= start) : -1;

    comments.push({
      id,
      author: attr(m[1], "author"),
      date: attr(m[1], "date"),
      text,
      anchorText,
      paragraphIndex,
    });
  }
  // TODO: replies and resolved state live in word/commentsExtended.xml (w15:paraIdParent, w15:done).
  return comments;
}

export async function readDocx(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const documentXml = await zip.file("word/document.xml")?.async("string");
  if (!documentXml) throw new Error("Not a Word document: word/document.xml is missing.");
  const commentsXml = (await zip.file("word/comments.xml")?.async("string")) ?? "";

  const paragraphs = parseParagraphs(documentXml);
  const comments = parseComments(commentsXml, documentXml, paragraphs);
  return {
    paragraphs: paragraphs.map(({ offset, ...p }) => p),
    comments,
  };
}
