// Suggested edits ({ find, replace }) as the app shows and applies them. Plain functions with no DOM, so they
// can be tested in Node (test/edit.test.js).

const PUNCT = ".,;:!?";

/** True when the replacement is only punctuation or spaces: the edit really removes `find`. */
export const isRemoval = (edit) => Boolean(edit?.find) && [...(edit.replace ?? "")].every((ch) => ch.trim() === "" || PUNCT.includes(ch));

/**
 * The replacement to put in the document, fitted to the text around the phrase it replaces, so applying an edit
 * never doubles punctuation. The model often copies the phrase without its closing full stop and then ends the
 * replacement with one ("…fencing" + "." before an existing "." gives "fencing..").
 * @param {string} replace  the model's replacement
 * @param {string} before   the character just before the replaced phrase ("" at the start of the paragraph)
 * @param {string} after    the character just after it ("" at the end of the paragraph)
 */
export function fitReplacement(replace, before = "", after = "") {
  let text = replace.trim(); // the server trims replacements too (src/agent.js)
  // punctuation at the end that the text after already supplies
  while (text && PUNCT.includes(text.at(-1)) && after && PUNCT.includes(after)) text = text.slice(0, -1).trimEnd();
  // punctuation at the start that the text before already ends with
  while (text && PUNCT.includes(text[0]) && before && PUNCT.includes(before)) text = text.slice(1).trimStart();
  // A replacement that was only punctuation removes the phrase, unless nothing else ends the sentence.
  if (!text.trim() && replace.trim() && !after && !PUNCT.includes(before)) return replace.trim();
  return text;
}

/** The line shown under "Suggested edit:" (and written into the download): the wording, or what to remove. */
export function describeEdit(edit) {
  if (isRemoval(edit)) return `Remove “${edit.find.replace(/^[\s,;:]+|\s+$/g, "")}”`;
  return `E.g. ${edit.replace}`;
}
