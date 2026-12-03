// Small text helpers shared by the baseline engine, the agent tools and the exporter.
const STOP = new Set(
  "a an the and or but of to in on at for with by from as is are was were be been this that these those it its we you they our your their please make sure not no do does did have has had will would should could can may might also than then so if into about more most some any each how what who when where which why".split(" "),
);

// Lower-case words, stop words dropped, truncated to 5 letters so "coordinates" ~ "coordinator".
export function stems(text) {
  return (text.toLowerCase().match(/[a-z0-9$%]+/g) ?? []).filter((w) => !STOP.has(w)).map((w) => w.slice(0, 5));
}

export function jaccard(a, b) {
  const A = new Set(a);
  const B = new Set(b);
  if (!A.size || !B.size) return 0;
  let both = 0;
  for (const x of A) if (B.has(x)) both++;
  return both / (A.size + B.size - both);
}

// Which paragraph of the new version is the descendant of this old paragraph?
// Best word overlap wins; below the threshold fall back to the same position.
export function locateParagraph(oldText, newParagraphs, fallbackIndex = 0) {
  const want = stems(oldText);
  let best = { index: -1, score: 0 };
  for (const p of newParagraphs) {
    const score = jaccard(want, stems(p.text));
    if (score > best.score) best = { index: p.index, score };
  }
  if (best.score >= 0.3) return best.index;
  return Math.min(Math.max(fallbackIndex, 0), Math.max(newParagraphs.length - 1, 0));
}
