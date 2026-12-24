import assert from "node:assert/strict";
import test from "node:test";

import { parseFrontmatter } from "../src/lib/frontmatter.js";

test("a UTF-8 BOM keeps valid Windows-written skill frontmatter readable", () => {
  const markdown = "\uFEFF---\r\nname: example\r\ndescription: Use when testing.\r\n---\r\n# Example\r\n";
  const parsed = parseFrontmatter(markdown);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.data.name, "example");
  assert.equal(parsed.data.description, "Use when testing.");
  assert.equal(parsed.body, "# Example\n");
});
