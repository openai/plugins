import assert from "node:assert/strict";
import test from "node:test";

import { parseFrontmatter } from "../src/lib/frontmatter.js";

test("frontmatter accepts nested YAML at its authored indentation", () => {
  const result = parseFrontmatter([
    "---", "name: example", "description: Use when testing.",
    "metadata:", "    category: local", "    tags:", "         - tests",
    "    audience: developers", "---", "# Example",
  ].join("\n"));
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.data.metadata, { category: "local", tags: ["tests"], audience: "developers" });
});
