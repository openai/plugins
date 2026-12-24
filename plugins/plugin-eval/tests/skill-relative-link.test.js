import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";

import { evaluateSkill } from "../src/evaluators/skill.js";

test("relative link checks resolve paths apart from URL encoding and fragments", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "plugin-eval-relative-link-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, "teaching notes.md"), "# Setup\n");
  await writeFile(path.join(root, "guide#book.md"), "# Guide\n");
  await writeFile(
    path.join(root, "SKILL.md"),
    [
      "---",
      "name: example",
      "description: Use when testing relative URLs.",
      "---",
      "[Setup](teaching%20notes.md#setup)",
      "[Guide](guide%23book.md?view=all#guide)",
      "[Missing](missing.md#section)",
    ].join("\n"),
  );
  const result = await evaluateSkill(root);
  assert.deepEqual(
    result.checks.find((check) => check.id === "broken-relative-links")?.evidence,
    ["missing.md#section"],
  );
});
