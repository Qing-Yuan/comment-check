import { test } from "node:test";
import assert from "node:assert/strict";
import { stackCards } from "../public/stack.js";

const GAP = 8;

test("no active card: overlapping cards are pushed down by the gap", () => {
  const { tops } = stackCards([{ at: 10, height: 50 }, { at: 20, height: 40 }, { at: 30, height: 30 }]);
  assert.deepEqual(tops, [10, 68, 116]);
});

test("no active card: a card never goes above its own text, nor above the column top", () => {
  const { tops } = stackCards([{ at: 100, height: 20 }, { at: 500, height: 20 }, { at: -40, height: 20 }]);
  assert.equal(tops[0], 100);
  assert.equal(tops[1], 500, "plenty of room, so it stays level with its text");
  // A text above the column top is pulled down to 0 only when nothing is above it; here it follows the stack.
  assert.equal(tops[2], 528);
  assert.deepEqual(stackCards([{ at: -40, height: 20 }]).tops, [0]);
});

test("no active card: an unanchored card stacks after the previous one", () => {
  const { tops } = stackCards([{ at: 30, height: 50 }, { at: undefined, height: 20 }, { at: undefined, height: 10 }]);
  assert.deepEqual(tops, [30, 30 + 50 + GAP, 30 + 50 + GAP + 20 + GAP]);
});

test("an empty column has no tops and zero height", () => {
  assert.deepEqual(stackCards([]), { tops: [], hidden: 0, bottom: 0 });
});

test("active card sits exactly level with its text, later cards stack below with the gap", () => {
  const cards = [{ at: 100, height: 300 }, { at: 120, height: 60 }, { at: 130, height: 60 }, { at: 1000, height: 60 }];
  const { tops } = stackCards(cards, { activeIndex: 0 });
  assert.equal(tops[0], 100);
  assert.equal(tops[1], 100 + 300 + GAP);
  assert.equal(tops[2], tops[1] + 60 + GAP);
  assert.equal(tops[3], 1000, "a later card with room stays level with its text");
});

test("active card in the middle: earlier cards stack upward, may go negative", () => {
  const cards = [{ at: 20, height: 100 }, { at: 30, height: 100 }, { at: 40, height: 100 }, { at: 50, height: 100 }];
  const { tops } = stackCards(cards, { activeIndex: 2 });
  assert.equal(tops[2], 40);
  assert.equal(tops[1], 40 - 100 - GAP);
  assert.equal(tops[0], tops[1] - 100 - GAP);
  assert.ok(tops[0] < 0);
  assert.equal(tops[3], 40 + 100 + GAP);
});

test("earlier cards stay level with their text when there is room above the active one", () => {
  const { tops } = stackCards([{ at: 10, height: 20 }, { at: 500, height: 20 }], { activeIndex: 1 });
  assert.deepEqual(tops, [10, 500]);
});

test("an unanchored card before the active one stacks directly above it", () => {
  const { tops } = stackCards([{ at: undefined, height: 30 }, { at: 200, height: 50 }], { activeIndex: 1 });
  assert.deepEqual(tops, [200 - 30 - GAP, 200]);
});

test("an active index pointing at an unanchored card is ignored", () => {
  const cards = [{ at: 10, height: 20 }, { at: undefined, height: 20 }];
  assert.deepEqual(stackCards(cards, { activeIndex: 1 }), stackCards(cards));
  assert.deepEqual(stackCards(cards, { activeIndex: 5 }), stackCards(cards));
});

test("hidden counts only cards entirely above the top edge", () => {
  const stack = (top, height) => stackCards([{ at: top, height }, { at: top + height + GAP, height: 10 }], { activeIndex: 1 });
  // Active card 1 sits at top + height + GAP, so card 0 lands exactly on `top`.
  assert.equal(stack(-23, 236).hidden, 0, "partly visible: not hidden");
  assert.equal(stack(-250, 236).hidden, 1, "entirely above: hidden");
  assert.equal(stack(-236, 236).hidden, 1, "bottom exactly at 0 counts as hidden");
  assert.equal(stack(-235, 236).hidden, 0, "one pixel visible: not hidden");
});

test("hidden counts every card above the edge", () => {
  const cards = [{ at: 0, height: 50 }, { at: 0, height: 50 }, { at: 0, height: 50 }, { at: 30, height: 50 }];
  const { tops, hidden } = stackCards(cards, { activeIndex: 3 });
  assert.deepEqual(tops, [-144, -86, -28, 30]);
  assert.equal(hidden, 2, "-28 + 50 > 0, so the third card still shows");
});

test("bottom is the end of the downward stack (including the trailing gap)", () => {
  const { bottom } = stackCards([{ at: 10, height: 50 }, { at: 20, height: 40 }]);
  assert.equal(bottom, 10 + 50 + GAP + 40 + GAP);
});

test("bottom follows the active card's downward stack, not the cards above it", () => {
  const cards = [{ at: 0, height: 500 }, { at: 100, height: 20 }];
  const { bottom } = stackCards(cards, { activeIndex: 1 });
  assert.equal(bottom, 100 + 20 + GAP);
});

test("bottom is never negative", () => {
  const { bottom } = stackCards([{ at: -500, height: 20 }, { at: -400, height: 20 }], { activeIndex: 1 });
  assert.equal(bottom, 0);
  assert.equal(stackCards([{ at: -100, height: 10 }], { activeIndex: 0 }).bottom, 0);
});

// A small seeded PRNG (mulberry32), so a failure reproduces.
function prng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("property: no two cards overlap, whatever the texts and the active card", () => {
  const rand = prng(12345);
  for (let n = 0; n < 500; n++) {
    const count = 1 + Math.floor(rand() * 10);
    // Anchored cards come first in order of their text (as place() sorts them), unanchored ones after.
    const anchored = Math.floor(rand() * (count + 1));
    const ats = Array.from({ length: anchored }, () => Math.round(rand() * 1500 - 200)).sort((a, b) => a - b);
    const cards = Array.from({ length: count }, (_, i) => ({
      at: i < anchored ? ats[i] : undefined,
      height: 20 + Math.round(rand() * 300),
    }));
    const activeIndex = anchored && rand() < 0.7 ? Math.floor(rand() * anchored) : -1;
    const gap = rand() < 0.5 ? GAP : Math.round(rand() * 20);
    const { tops, hidden, bottom } = stackCards(cards, { activeIndex, gap });
    const input = JSON.stringify({ cards, activeIndex, gap });

    assert.equal(tops.length, count, input);
    assert.ok(tops.every(Number.isFinite), input);
    const order = cards.map((c, i) => ({ top: tops[i], height: c.height })).sort((a, b) => a.top - b.top);
    for (let i = 1; i < order.length; i++) {
      assert.ok(order[i].top >= order[i - 1].top + order[i - 1].height + gap - 0.001, `overlap for ${input}`);
    }
    if (activeIndex >= 0) assert.equal(tops[activeIndex], cards[activeIndex].at, input);
    assert.ok(bottom >= 0, input);
    assert.ok(hidden >= 0 && hidden <= count, input);
  }
});
