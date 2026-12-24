import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";

import { readJson } from "../src/lib/files.js";

test("reads Windows-written UTF-8 JSON and still rejects malformed JSON", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "plugin-eval-json-encoding-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, "report.json");
  await writeFile(file, '\uFEFF{"name":"Café"}\r\n', "utf8");
  assert.deepEqual(await readJson(file), { name: "Café" });
  await writeFile(file, "\uFEFF{", "utf8");
  await assert.rejects(readJson(file), SyntaxError);
});
