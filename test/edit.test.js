import { test } from "node:test";
import assert from "node:assert/strict";
import { describeEdit, fitReplacement, isRemoval } from "../public/edit.js";

test("a replacement ending the sentence does not double the full stop that follows it", () => {
  // The phrase was copied without its full stop, and the replacement ends with one.
  assert.equal(fitReplacement("soil $5,000, tools $3,000.", "", "."), "soil $5,000, tools $3,000");
  assert.equal(fitReplacement("Done!", " ", "?"), "Done");
});

test("a replacement of only punctuation, before punctuation that is already there, removes the phrase", () => {
  // Seen from the agent: find ", and the remainder for setup and other costs", replace "." before the final "."
  assert.equal(fitReplacement(".", "g", "."), "");
  assert.equal(fitReplacement(" , ", "x", ","), "");
});

test("punctuation the text does not already have is kept", () => {
  assert.equal(fitReplacement("fencing $4,000.", "", ""), "fencing $4,000.");
  assert.equal(fitReplacement("fencing $4,000", "", "."), "fencing $4,000");
  assert.equal(fitReplacement("and more", " ", " "), "and more");
  // Nothing else would end the sentence, so the full stop stays even though it is the whole replacement.
  assert.equal(fitReplacement(".", "g", ""), ".");
});

test("leading punctuation the text before already ends with is dropped", () => {
  assert.equal(fitReplacement(", and tools", ",", " "), "and tools");
  assert.equal(fitReplacement(", and tools", "l", " "), ", and tools");
});

test("removals are recognised and described as such", () => {
  const removal = { find: ", and the remainder for setup and other costs", replace: "." };
  assert.equal(isRemoval(removal), true);
  assert.equal(isRemoval({ find: "x", replace: "" }), true);
  assert.equal(isRemoval({ find: "", replace: "." }), false, "no phrase, nothing to remove");
  assert.equal(isRemoval({ find: "x", replace: "y." }), false);
  assert.equal(describeEdit(removal), "Remove “and the remainder for setup and other costs”");
  assert.equal(describeEdit({ find: "a", replace: "Soil $X." }), "E.g. Soil $X.");
});
