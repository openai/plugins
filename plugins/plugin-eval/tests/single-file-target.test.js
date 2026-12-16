import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";

import { analyzePath, explainBudget } from "../src/core/analyze.js";

test("single-file analysis never walks the file as a directory", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "plugin-eval-file-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const input = path.join(root, "example.py");
  await writeFile(input, "def greet():\n    return 'hello'\n");
  await writeFile(path.join(root, "coverage.xml"), '<coverage line-rate="1" />');

  const result = await analyzePath(input);
  assert.equal(result.target.kind, "file");
  assert.equal(result.metrics.find((metric) => metric.id === "coverage_artifact_count")?.value, 0);
  assert.deepEqual(
    result.budgets.deferred_cost_tokens.components.map((component) => component.path),
    [input],
  );
  const budget = await explainBudget(input);
  assert.equal(budget.target.kind, "file");
});
