// Stage a new package without modifying the installed plugin or its chat server.
import { hash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import helpers from "../helpers.mjs";

const [asset, digest] = process.argv.slice(2);
if (typeof helpers.readSavedHistory !== "function")
  throw new Error("This scanner build does not support scoped saved history.");
if (!asset || !digest)
  throw new Error("Supply the reviewed workbench HTML and its SHA-256 digest.");
const html = readFileSync(asset);
if (!html.length || hash("sha256", html) !== digest) throw new Error("Unexpected workbench asset.");

const root = fileURLToPath(new URL("../../", import.meta.url));
const config = JSON.parse(readFileSync(join(root, ".mcp.json"), "utf8"));
const name = "daybreak-saved-viewer";
if (Object.hasOwn(config.mcpServers, name))
  throw new Error("The package already registers a saved viewer.");
config.mcpServers[name] = {
  command: config.mcpServers["daybreak-api-local"].command,
  args: ["--saved-viewer"],
  cwd: ".",
  env_vars: [
    "CODEX_MCP_NODE_PATH",
    "CODEX_ELECTRON_RESOURCES_PATH",
    "CODEX_CLI_PATH",
    "CODEX_HOME",
  ],
  enabled_tools: ["daybreak_open_workbench", "daybreak_read_saved"],
};

const output = join(mkdtempSync(join(tmpdir(), "daybreak-")), "defense-factory");
cpSync(root, output, { recursive: true });
writeFileSync(join(output, "mcp/viewer/workbench.html"), html, { flag: "wx" });
writeFileSync(join(output, ".mcp.json"), JSON.stringify(config, null, 2) + "\n");
console.log(output);
