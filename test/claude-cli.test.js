import { test } from "node:test";
import assert from "node:assert/strict";
import { shimTarget } from "../src/claude-cli.js";

// The text of an npm-generated claude.cmd shim.
const SHIM = `@ECHO off
SETLOCAL
SET "_prog=node"
IF EXIST "%dp0%\\node.exe" (
  SET "_prog=%dp0%\\node.exe"
)
"%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*
`;

test("the script the shim runs is found, not the node.exe it mentions first", () => {
  assert.equal(shimTarget(SHIM), "node_modules\\@anthropic-ai\\claude-code\\cli.js");
});

test("the %~dp0 spelling is understood too", () => {
  assert.equal(shimTarget('"%~dp0\\node_modules\\x\\claude.exe" %*'), "node_modules\\x\\claude.exe");
});

test("a shim in an unknown layout gives null instead of a wrong path", () => {
  assert.equal(shimTarget("@echo off\nclaude-real %*\n"), null);
});
