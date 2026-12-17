import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";

import { analyzePath } from "../src/core/analyze.js";

test("numeric skill names and non-string descriptions produce validation findings", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "plugin-eval-metadata-types-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(
    path.join(root, "SKILL.md"),
    "---\nname: 123\ndescription: true\n---\n# Example\n",
  );
  const result = await analyzePath(root);
  const checks = result.checks.map((check) => check.id);
  assert.ok(checks.includes("name-not-hyphen-case"));
  assert.ok(checks.includes("description-not-text"));
  assert.ok(Number.isFinite(result.budgets.trigger_cost_tokens.value));
});
