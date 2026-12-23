import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { summarizeCodexEvents } from "../src/core/benchmark-events.js";

test("benchmark events without finite token counts leave usage unavailable", () => {
  const summary = summarizeCodexEvents([
    { type: "thread.started" },
    { type: "turn.completed", usage: { input_tokens: "3", total_tokens: Infinity } },
  ]);
  assert.equal(summary.usageAvailability, "unavailable");
  assert.equal(summary.usage, null);
});

test("nested token details do not replace usage", () => {
  const usage = { input_tokens: 8, output_tokens: 3, input_token_details: { cached_tokens: 2 } };
  const summary = summarizeCodexEvents([{ type: "turn.completed", usage }]);
  assert.equal(summary.usage.total_tokens, 11);
  assert.deepEqual(summary.usage.raw, usage);
});

test("the last real usage survives trailing events", () => {
  const summary = summarizeCodexEvents([
    { usage: { input_tokens: 8 } },
    { response: { usage: { total_tokens: 12 } } },
    { type: "turn.completed" },
  ]);
  assert.equal(summary.usage.total_tokens, 12);
});

test("an explicit zero is a usage sample", () => {
  const summary = summarizeCodexEvents([{ usage: { input_tokens: 0 } }]);
  assert.equal(summary.usageAvailability, "present");
  assert.equal(summary.usage.total_tokens, 0);
});

async function analyzeUsage(t, samples) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "plugin-eval-usage-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "usage.json");
  await fs.writeFile(file, JSON.stringify(samples));
  const args = ["scripts/plugin-eval.js", "analyze", "fixtures/minimal-skill", "--observed-usage", file];
  return spawnSync(process.execPath, args, {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
}

test("analyze rejects an empty observed usage payload", async (t) => {
  const result = await analyzeUsage(t, { usage: {} });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no usage payloads could be parsed/);
});

test("empty observed usage does not dilute real samples", async (t) => {
  const result = await analyzeUsage(t, [
    { response: { usage: {} } },
    { usage: { input_tokens: 8, output_tokens: 3 } },
    { usage: { total_tokens: 0 } },
  ]);
  assert.equal(result.status, 0, result.stderr);
  const { observedUsage } = JSON.parse(result.stdout);
  assert.equal(observedUsage.sampleCount, 2);
  assert.equal(observedUsage.totalTokens.average, 5.5);
});
