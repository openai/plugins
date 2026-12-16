import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";

const bootstrap = fileURLToPath(new URL("../scripts/bootstrap-prototype.mjs", import.meta.url));

for (const template of ["prototype", "mobile-app"]) {
  test(`bootstrap keeps ${template} package metadata aligned`, () => {
    const fixture = mkdtempSync(path.join(tmpdir(), "prototype-lock-"));
    try {
      const destination = path.join(fixture, "new-app");
      execFileSync(process.execPath, [bootstrap, "--dest", destination, "--template", template]);
      const readJson = (file) => JSON.parse(readFileSync(path.join(destination, file), "utf8"));
      const manifest = readJson("package.json");
      const lock = readJson("package-lock.json");
      assert.equal(manifest.name, "new-app");
      assert.equal(lock.name, manifest.name);
      assert.equal(lock.packages[""].name, manifest.name);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });
}
