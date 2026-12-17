import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";

const bootstrap = fileURLToPath(new URL("../scripts/bootstrap-prototype.mjs", import.meta.url));

test("misspelled or incomplete bootstrap flags fail before writing files", () => {
  const cwd = mkdtempSync(path.join(tmpdir(), "prototype-invalid-"));
  try {
    for (const [args, expected] of [
      [["--dset", "example"], "Unknown option: --dset"],
      [["--dest"], "Missing value for --dest"],
      [["--dest="], "Missing value for --dest"],
    ]) {
      const result = spawnSync(process.execPath, [bootstrap, ...args], { cwd, encoding: "utf8" });
      assert.notEqual(result.status, 0);
      assert.ok(result.stderr.includes(expected), result.stderr);
      assert.deepEqual(readdirSync(cwd), []);
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
