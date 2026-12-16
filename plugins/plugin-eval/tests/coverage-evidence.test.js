import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";

import { analyzeCoverageArtifacts } from "../src/evaluators/coverage.js";

test("invalid coverage files do not replace usable measurements", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "plugin-eval-coverage-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, "coverage-final.json"), "{ incomplete");
  await writeFile(path.join(root, "coverage-summary.json"), '{"total":{"lines":{"pct":"Unknown"}}}');
  await writeFile(path.join(root, "coverage.xml"), '<coverage line-rate="1.5" />');
  await writeFile(path.join(root, "lcov.info"), "SF:example.js\nLF:4\nLH:3\nend_of_record\n");

  const result = await analyzeCoverageArtifacts(root);
  assert.equal(result.metrics.find((metric) => metric.id === "coverage_percent")?.value, 75);
  assert.deepEqual(
    result.artifacts[0].data.files,
    [{ path: "lcov.info", coverage: 75 }],
  );
  assert.deepEqual(
    result.checks.find((check) => check.id === "coverage-artifacts-unreadable")?.evidence,
    ["coverage-final.json", "coverage-summary.json", "coverage.xml"],
  );
});
