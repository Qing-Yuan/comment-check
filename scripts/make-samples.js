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

// Fictional case 2, built so that matching words gives the wrong answer: one fix uses completely
// different words, one reply uses the comment's words without answering, one fix is only half done.
const workshop = {
  old: [
    { text: "1. Overview", heading: true },
    { text: "The workshop is planned for 14 June and expects 120 attendees." },
    { text: "2. Budget", heading: true },
    {
      text: "Budget approval is pending.",
      comment: { author: "Dana", text: "Who has the authority to approve this?" },
    },
    {
      text: "Registration closes soon.",
      comment: { author: "Eli", text: "Please give an actual closing date." },
    },
    {
      text: "The event costs will be covered by sponsors.",
      comment: { author: "Fay", text: "Add the cost of the venue and of the catering." },
    },
  ],
  new: [
    { text: "1. Overview", heading: true },
    { text: "The workshop is planned for 14 June and expects 120 attendees." },
    { text: "2. Budget", heading: true },
    { text: "Final sign-off rests with the finance lead, Priya Nair." },
    { text: "Registration closes soon, and we will announce the closing date shortly." },
    { text: "The event costs will be covered by sponsors. Venue hire is $2,400; catering is still to be quoted." },
  ],
  expected: {
    0: "addressed", // answered with different words: the finance lead signs off
    1: "not_addressed", // says "closing date" but gives none
    2: "partial", // venue cost given, catering not
  },
};

// Fictional case 3: every edit does what its comment asks, but only the first breakdown is correct: one adds up
// wrongly (total stated before or after its parts) and one still has placeholders. The code-computed checks must
// keep the flawed ones from being called addressed.
const ledger = {
  old: [
    { text: "1. Budget", heading: true },
    {
      text: "Total cost is estimated at $12,000.",
      comment: { author: "Gus", text: "Please break the $12,000 down by item." },
    },
    {
      text: "Volunteer costs are estimated at $2,000.",
      comment: { author: "Hana", text: "Please itemise the volunteer costs." },
    },
    {
      text: "Equipment is budgeted at $4,000.",
      comment: { author: "Ivan", text: "Please itemise the equipment costs." },
    },
    {
      text: "Training is budgeted at $900.",
      comment: { author: "Jo", text: "Please itemise the training costs." },
    },
  ],
  new: [
    { text: "1. Budget", heading: true },
    { text: "Soil $5,000, tools $3,000, fencing $3,000, other $1,000, totaling $12,000." },
    { text: "Stipends $1,500, training $500, insurance $700, totaling $2,000." },
    { text: "Equipment is budgeted at $4,000, broken down as mowers $2,500 and trimmers $1,000." },
    { text: "Training is budgeted at $900, broken down as workshops $X and materials $Y." },
  ],
  expected: {
    0: "addressed", // itemised, and the items add up to $12,000
    1: "partial", // itemised, but $1,500 + $500 + $700 is $2,700, not $2,000
    2: "partial", // total first, then a breakdown that adds up to $3,500, not $4,000
    3: ["partial", "not_addressed"], // breakdown that is only placeholders ($X, $Y): either is fair, "addressed" is not
  },
};

for (const [name, c] of Object.entries({ garden, workshop, ledger })) {
  const dir = new URL(`../evals/cases/${name}/`, import.meta.url);
  await mkdir(dir, { recursive: true });
  await writeFile(new URL("old.docx", dir), await buildDocx(c.old));
  await writeFile(new URL("new.docx", dir), await buildDocx(c.new));
  await writeFile(new URL("expected.json", dir), JSON.stringify(c.expected, null, 2) + "\n");
  console.log(`Wrote evals/cases/${name}/{old.docx,new.docx,expected.json}`);
}
