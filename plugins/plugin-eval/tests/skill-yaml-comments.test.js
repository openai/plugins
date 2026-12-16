import assert from "node:assert/strict";
import test from "node:test";

import { parseFrontmatter } from "../src/lib/frontmatter.js";

test("YAML scalar comments do not become skill metadata", () => {
  const result = parseFrontmatter([
    "---", "name: example # identifier",
    'description: "Use when # is meaningful." # comment',
    "metadata:", "  route: https://example.test/file#anchor # retained URL", "---",
  ].join("\n"));
  assert.deepEqual(result.errors, []);
  assert.equal(result.data.name, "example");
  assert.equal(result.data.description, "Use when # is meaningful.");
  assert.equal(result.data.metadata.route, "https://example.test/file#anchor");
});
