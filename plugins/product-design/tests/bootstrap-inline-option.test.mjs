import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";

const bootstrap = fileURLToPath(new URL("../scripts/bootstrap-prototype.mjs", import.meta.url));

test("inline destination preserves equals signs in the path", () => {
  const fixture = mkdtempSync(path.join(tmpdir(), "prototype-inline-"));
  try {
    const destination = path.join(fixture, "release=demo");
    const result = execFileSync(process.execPath, [bootstrap, `--dest=${destination}`]);
    assert.equal(JSON.parse(result).root, destination);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
