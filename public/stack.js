// Pure arithmetic behind the comment column: where each card goes, given where its text is.
// No DOM here, so it can be tested on its own (test/stack.test.js).

// cards: [{ at, height }] in document order. `at` is the top of the card's text relative to the column's top
// (undefined when the card has no text to line up with); `height` is the card's height in px.
// activeIndex: the card the author is working on, or -1 for none. It sits exactly level with its text; the cards
// after it stack below it and the cards before it stack upwards from it, so a long comment never pushes it away
// from its text. Without one, every card goes as close to its text as the cards above it allow.
// Returns:
//   tops    each card's top in px relative to the column (cards before the active one may be negative)
//   hidden  how many cards lie entirely above the column's top edge (partly visible ones do not count)
//   bottom  the height to give the column: where the next card below the stack would start (the last card's
//           bottom plus the gap), never negative
export function stackCards(cards, { activeIndex = -1, gap = 8 } = {}) {
  // A card without text cannot be level with anything, so it cannot be the active one.
  const active = cards[activeIndex]?.at !== undefined ? activeIndex : -1;
  const from = active < 0 ? 0 : active;
  const tops = [];
  let y = 0;
  for (let i = from; i < cards.length; i++) {
    const { at, height } = cards[i];
    if (i === active) y = at;
    else if (at !== undefined) y = Math.max(y, at);
    tops[i] = y;
    y += height + gap;
  }
  for (let i = from - 1; i >= 0; i--) {
    const { at, height } = cards[i];
    tops[i] = Math.min(at === undefined ? Infinity : at, tops[i + 1] - height - gap);
  }
  const hidden = tops.filter((t, i) => t + cards[i].height <= 0).length;
  return { tops, hidden, bottom: Math.max(y, 0) };
}
