import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { analyzePath } from "../src/core/analyze.js";
import { initializeBenchmark } from "../src/core/benchmark.js";
import { writeText } from "../src/lib/files.js";

async function copySkill(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "plugin-eval-skill-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.cp(new URL("../fixtures/minimal-skill/", import.meta.url), root, { recursive: true });
  return root;
}

test("benchmark config and run files do not change skill support, code, or deferred tokens", async (t) => {
  const root = await copySkill(t);
  const before = await analyzePath(root);
  await initializeBenchmark(root);
  const run = path.join(root, ".plugin-eval", "runs", "example");
  await writeText(path.join(run, "benchmark-run.json"), "{}");
  await writeText(path.join(run, "sample.ts"), "export const sample = 1;");

  const after = await analyzePath(root);
  assert.equal(after.workflowGuide.workflowStatus.hasBenchmarkConfig, true);
  assert.equal(after.metrics.find((metric) => metric.id === "support_file_count").value, 1);
  assert.equal(after.metrics.some((metric) => metric.id === "ts_file_count"), false);
  assert.deepEqual(after.budgets.deferred_cost_tokens, before.budgets.deferred_cost_tokens);
});

test("coverage discovery keeps project coverage and ignores benchmark runs", async (t) => {
  const root = await copySkill(t);
  await writeText(path.join(root, "coverage", "lcov.info"), "LF:4\nLH:3\n");
  await writeText(path.join(root, ".plugin-eval", "runs", "example", "lcov.info"), "LF:1\nLH:1\n");

  const { metrics } = await analyzePath(root);
  assert.equal(metrics.find((metric) => metric.id === "coverage_artifact_count").value, 1);
  assert.equal(metrics.find((metric) => metric.id === "coverage_percent").value, 75);
});
