import { createInterface } from "node:readline";
import { readFileSync } from "node:fs";
import { readView } from "./history.mjs";
import { readSchema } from "./requests.mjs";
import helpers from "../helpers.mjs";

const { version } = JSON.parse(
  readFileSync(new URL("../../.codex-plugin/plugin.json", import.meta.url), "utf8"),
);

// This registration has no scan, model, filesystem or write tools.
const icons = ["light", "dark"].map((theme) => {
  const file = theme === "light" ? "defense-factory.svg" : "defense-factory-dark.svg";
  const svg = readFileSync(new URL("../../assets/" + file, import.meta.url));
  return {
    theme,
    mimeType: "image/svg+xml",
    sizes: ["any"],
    src: "data:image/svg+xml;base64," + svg.toString("base64"),
  };
});
const uri = "ui://daybreak/workbench.html";
const mimeType = "text/html;profile=mcp-app";
const resource = { uri, name: "Daybreak", mimeType };
const annotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const opener = {
  name: "daybreak_open_workbench",
  title: "Daybreak",
  icons,
  description: "Open saved Daybreak results on this computer.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations,
  _meta: {
    ui: { resourceUri: uri, visibility: ["app"] },
    "openai/ui": { entrypoints: [{ type: "global" }] },
  },
};
const read = {
  name: "daybreak_read_saved",
  title: "Read saved Daybreak results",
  description: "Read the approved saved history for this profile.",
  inputSchema: readSchema,
  annotations,
  _meta: { ui: { visibility: ["app"] } },
};
function content(structuredContent) {
  return { content: [{ type: "text", text: "Daybreak saved results." }], structuredContent };
}
async function respond(method, params, readHistory) {
  switch (method) {
    case "initialize":
      return {
        protocolVersion: ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"].includes(
          params.protocolVersion,
        )
          ? params.protocolVersion
          : "2025-11-25",
        serverInfo: {
          name: "daybreak-saved-viewer",
          title: "Daybreak",
          icons,
          version,
        },
        capabilities: { tools: {}, resources: {} },
      };
    case "ping":
      return {};
    case "tools/list":
      return { tools: [opener, read] };
    case "resources/list":
      return { resources: [resource] };
    case "resources/templates/list":
      return { resourceTemplates: [] };
    case "resources/read":
      if (params.uri === uri)
        return {
          contents: [
            {
              uri,
              mimeType,
              text: readFileSync(new URL("./workbench.html", import.meta.url), "utf8"),
              _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } } },
            },
          ],
        };
      break;
    case "tools/call": {
      const args = params.arguments === undefined ? {} : params.arguments;
      if (args == null || typeof args !== "object" || Array.isArray(args)) break;
      if (params.name === opener.name && Object.keys(args).length === 0)
        return content({ source: "saved", readOnly: true });
      if (params.name === read.name) return content({ data: readView(readHistory, args) });
      break;
    }
    default:
      return undefined;
  }
  throw new Error("Invalid request");
}
// Access is supplied by the trusted host in process, never in a tool argument.
export async function serve(currentAccess) {
  const readHistory = (request) => helpers.readSavedHistory(currentAccess, request);
  for await (const line of createInterface({ input: process.stdin })) {
    let id = null;
    try {
      const msg = JSON.parse(line);
      if (msg.id === undefined) continue;
      if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string")
        throw new Error("Invalid request");
      id = msg.id;
      const { method, params = {} } = msg;
      const result = await respond(method, params, readHistory);
      console.log(
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          ...(result === undefined
            ? { error: { code: -32601, message: "Unsupported method" } }
            : { result }),
        }),
      );
    } catch {
      console.log(
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: "Request unavailable in the saved viewer" },
        }),
      );
    }
  }
}
