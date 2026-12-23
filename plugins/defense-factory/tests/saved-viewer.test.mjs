import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readView } from "../mcp/viewer/history.mjs";

test("the viewer is separate from chat and defaults to no access", () => {
  const { mcpServers } = JSON.parse(readFileSync(new URL("../.mcp.json", import.meta.url), "utf8"));
  const chat = mcpServers["daybreak-api-local"].enabled_tools;
  const requests = [
    ["initialize", { protocolVersion: "2025-11-25" }],
    ["tools/list", {}],
    ["tools/call", { name: "daybreak_read_saved", arguments: { view: "access" } }],
    ["tools/call", { name: chat[0], arguments: {} }],
    ["resources/read", { uri: "file:///other" }],
  ];
  const input =
    requests
      .map(([method, params], id) => JSON.stringify({ jsonrpc: "2.0", id, method, params }))
      .join("\n") + "\n";
  const entry = fileURLToPath(new URL("../mcp/viewer/main.mjs", import.meta.url));
  const child = spawnSync(process.execPath, [entry], { input, encoding: "utf8", env: {} });
  assert.equal(child.status, 0, child.stderr);
  const replies = child.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(replies.length, requests.length);
  const { tools } = replies[1].result;
  assert.deepEqual(
    tools.map((t) => t.name),
    ["daybreak_open_workbench", "daybreak_read_saved"],
  );
  for (const tool of tools) {
    assert.deepEqual(tool._meta.ui.visibility, ["app"]);
    assert(!chat.includes(tool.name));
  }
  for (const reply of replies.slice(2)) assert.equal(reply.error.code, -32602);
});

test("the app can narrow a repository page but cannot supply its own scope", () => {
  const id = "a".repeat(64);
  let reads = 0;
  const read = (input) => {
    reads++;
    assert.deepEqual(input, { view: "repositories", repositoryId: id });
    return [
      {
        id,
        name: "example",
        openFindingsCount: 0,
        latestScan: { updatedAt: "2026-01-02T00:00:00Z" },
      },
    ];
  };
  const page = {
    view: "collection",
    kind: "repositories",
    sort: "updated_desc",
    limit: 1,
    repositoryId: id,
  };
  assert.equal(readView(read, page).rows[0].id, id);
  for (const extra of [
    { path: "." },
    { access: true },
    { profile: "example" },
    { targetId: id },
    { sql: "SELECT 1" },
    { limit: 51 },
  ])
    assert.throws(() => readView(read, { ...page, ...extra }));
  assert.equal(reads, 1);
});
