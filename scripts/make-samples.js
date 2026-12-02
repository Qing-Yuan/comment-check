// Generates fictional sample .docx pairs (old with comments, new revised) plus the
// expected verdicts, for demos and evals. Run: npm run samples
import JSZip from "jszip";
import { mkdir, writeFile } from "node:fs/promises";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const run = (text) => `<w:r><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;

// paragraphs: [{ text, heading?: true, comment?: { author, text } }]
async function buildDocx(paragraphs) {
  const comments = [];
  const body = paragraphs
    .map(({ text, heading, comment }) => {
      const pPr = heading ? `<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>` : "";
      if (!comment) return `<w:p>${pPr}${run(text)}</w:p>`;
      const id = comments.length;
      comments.push({ id, ...comment });
      return (
        `<w:p>${pPr}<w:commentRangeStart w:id="${id}"/>${run(text)}<w:commentRangeEnd w:id="${id}"/>` +
        `<w:r><w:commentReference w:id="${id}"/></w:r></w:p>`
      );
    })
    .join("");

  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>
</Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/></Relationships>`,
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W}"><w:body>${body}<w:sectPr/></w:body></w:document>`,
  );
  zip.file(
    "word/comments.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="${W}">${comments
      .map(
        (c) =>
          `<w:comment w:id="${c.id}" w:author="${esc(c.author)}" w:date="2026-11-20T09:00:00Z" w:initials="${esc(c.author[0])}">` +
          `<w:p>${run(c.text)}</w:p></w:comment>`,
      )
      .join("")}</w:comments>`,
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

// Fictional case: a community garden proposal reviewed by three people.
const garden = {
  old: [
    { text: "1. Summary", heading: true },
    {
      text: "The community garden will open in March 2027 and serve 40 households.",
      comment: { author: "Alice", text: "Opening date conflicts with the timeline in section 3 (April). Please make these consistent." },
    },
    { text: "2. Budget", heading: true },
    {
      text: "Total cost is estimated at $12,000.",
      comment: { author: "Bob", text: "Please break this down: how much for soil, tools and fencing?" },
    },
    { text: "3. Timeline", heading: true },
    { text: "Site preparation starts in January. Planting begins in April 2027." },
    { text: "4. Risks", heading: true },
    {
      text: "We do not foresee major risks.",
      comment: { author: "Carol", text: "Too vague. Add at least water supply and volunteer turnover." },
    },
    {
      text: "Volunteers will water the plots on weekends.",
      comment: { author: "Bob", text: "Who coordinates the volunteers?" },
    },
  ],
  new: [
    { text: "1. Summary", heading: true },
    { text: "The community garden will open in April 2027 and serve 40 households." },
    { text: "2. Budget", heading: true },
    { text: "Total cost is estimated at $12,000, covering materials and setup." },
    { text: "3. Timeline", heading: true },
    { text: "Site preparation starts in January. Planting begins in April 2027." },
    { text: "4. Risks", heading: true },
    { text: "We do not foresee major risks, though some may arise." },
    { text: "5. Volunteers", heading: true },
    { text: "A volunteer coordinator will run a weekly roster for watering and maintenance." },
  ],
  // Comment ids are assigned in order of appearance in the old document.
  expected: {
    0: "addressed", // date made consistent
    1: "not_addressed", // still no breakdown
    2: "not_addressed", // still vague
    3: "addressed", // answered in a new section, original paragraph deleted
  },
};

const dir = new URL("../evals/cases/garden/", import.meta.url);
await mkdir(dir, { recursive: true });
await writeFile(new URL("old.docx", dir), await buildDocx(garden.old));
await writeFile(new URL("new.docx", dir), await buildDocx(garden.new));
await writeFile(new URL("expected.json", dir), JSON.stringify(garden.expected, null, 2) + "\n");
console.log("Wrote evals/cases/garden/{old.docx,new.docx,expected.json}");
