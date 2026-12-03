import { test } from "node:test";
import assert from "node:assert/strict";
import { findIssues } from "../src/checks.js";

const issues = (text) => findIssues([{ index: 0, text }]);

test("parts then total: a wrong total is reported, a right one is not", () => {
  assert.equal(issues("Soil $5,000, tools $3,000, totaling $9,000.").length, 1);
  assert.equal(issues("Soil $5,000, tools $3,000, totaling $8,000.").length, 0);
});

test("total then breakdown with a total word", () => {
  assert.equal(issues("Total cost is $8,000, broken down as soil $5,000 and tools $2,000.").length, 1);
  assert.equal(issues("Total cost is $8,000, broken down as soil $5,000 and tools $3,000.").length, 0);
});

test("total then breakdown with no total word ('budgeted at $X, broken down as ...')", () => {
  const found = issues("Equipment is budgeted at $4,000, broken down as mowers $2,500 and trimmers $1,000.");
  assert.equal(found.length, 1);
  assert.equal(found[0].sumText, "$3,500");
  assert.equal(issues("Equipment is budgeted at $4,000, broken down as mowers $2,500 and trimmers $1,500.").length, 0);
  assert.equal(issues("Costs $9,000, made up of rent $4,000, staff $4,000 and insurance $1,000.").length, 0);
});

test("amounts that only follow a figure are not read as its breakdown without a breakdown phrase", () => {
  assert.equal(issues("The grant is $20,000. We will spend $5,000 on soil and $3,000 on tools.").length, 0);
  assert.equal(issues("Budget of $8,000: soil $5,000 and tools $1,000.").length, 0);
});

test("placeholders are reported", () => {
  assert.equal(issues("Workshops cost $X.")[0].kind, "placeholder");
});
