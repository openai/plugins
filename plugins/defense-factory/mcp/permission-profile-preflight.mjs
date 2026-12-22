// src/deep-scan/worker-writer.ts
import { execFile } from "node:child_process";
import { promisify } from "node:util";

// src/executable-path.ts
import { win32 } from "node:path";
function executablePathForSpawn(command) {
  if (process.platform !== "win32" || !win32.isAbsolute(command))
    return command;
  const root = win32.parse(command).root;
  return root === "\\" || root === "/" ? command : win32.toNamespacedPath(command);
}

// src/record.ts
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function asRecord(value) {
  return isRecord(value) ? value : void 0;
}

// ../scripts/codex_session.mjs
var POLICY_REFUSAL_MESSAGES = /* @__PURE__ */ new Set([
  "This content was flagged for possible biological risk.",
  "Request blocked by cyberPolicy.",
  "Request blocked by a safety policy violation.",
  "This content was flagged for possible cybersecurity risk.",
  "This content was flagged for possible cybersecurity risk. If this seems wrong, try rephrasing your request. To get authorized for security work, join the Trusted Access for Cyber program: https://chatgpt.com/cyber",
  "This content was flagged for potentially high-risk cyber activity.",
  "This request has been flagged for possible biological risk.",
  "This request has been flagged for possible cybersecurity risk.",
  "This request has been flagged for potentially high-risk cyber activity.",
  "The input was rejected by the content policy.",
  "Content policy violation",
  "This request was blocked due to a misalignment policy violation."
]);
function isPolicyRefusal(message) {
  return POLICY_REFUSAL_MESSAGES.has(
    message.trimEnd().replace(/^Error running remote compact task: /, "")
  );
}

// src/deep-scan/errors.ts
var DeepScanNonRetryableError = class extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "DeepScanNonRetryableError";
  }
};
function parentPolicyRefusal(error) {
  const { codex_error_info: code, message } = asRecord(error) ?? {};
  if (typeof message !== "string") return;
  if (code === "cyber_policy" || code === "bio_policy" || code === "misalignment_policy_violation")
    return message || code;
  if (code != null && code !== "invalid_prompt" && code !== "other") return;
  if (isPolicyRefusal(message)) return message;
}

// src/deep-scan/worker-writer.ts
var WORKER_DRAFT_TOOL = "record_codex_security_scan_draft";
function writerSettings(value) {
  const config = asRecord(value) ?? {};
  const server = asRecord(asRecord(config.mcp_servers)?.cs_artifacts);
  const settings = {};
  for (const key of [
    "enabled",
    "enabled_tools",
    "disabled_tools",
    "omit_tools_from"
  ]) {
    if (server?.[key] != null) settings[key] = server[key];
  }
  const features = asRecord(config.features);
  for (const key of [
    "code_mode",
    "code_mode_only",
    "code_mode_only_strict_3p_tools"
  ]) {
    if (features?.[key] != null) settings[key] = features[key];
  }
  return settings;
}
async function effectiveWriterSettings(response, profile, readModel) {
  const overrides = {};
  for (const entry of Array.isArray(response.layers) ? response.layers : []) {
    const layer = asRecord(entry);
    if (asRecord(layer?.name)?.type === "user") break;
    if (layer?.disabledReason != null) continue;
    for (const [key, value] of Object.entries(writerSettings(layer?.config)))
      overrides[key] ??= value;
  }
  const base = writerSettings(response.config);
  const {
    code_mode = base.code_mode,
    code_mode_only = base.code_mode_only,
    code_mode_only_strict_3p_tools: strict = base.code_mode_only_strict_3p_tools,
    omit_tools_from: omitted = base.omit_tools_from,
    ...filters
  } = { ...profile, ...overrides };
  const server = { ...base, ...filters };
  if (server.enabled === false) return { filters, unavailable: "missing" };
  const detail = filterExplanation(server);
  if (detail) return { filters, unavailable: { detail } };
  if (!Array.isArray(omitted) || !omitted.includes("direct"))
    return { filters };
  const deferred = !omitted.includes("deferred");
  const code = !omitted.includes("code_mode");
  if (deferred || code || strict === true) {
    const model = await readModel();
    if (!model) return { filters };
    const mode = model.tool_mode ?? (code_mode_only ? "code_mode_only" : code_mode ? "code_mode" : "direct");
    if (mode === "code_mode_only" && strict === true) return { filters };
    if (code && mode !== "direct") return { filters };
    if (deferred && model.supports_search_tool && mode !== "code_mode_only")
      return { filters };
  }
  return {
    filters,
    unavailable: {
      detail: "cs_artifacts.omit_tools_from leaves this worker no way to call the draft tool."
    }
  };
}
async function readCodexJson(options, args, profile) {
  try {
    await options.verifyExecutable();
    options.signal.throwIfAborted();
    const { stdout } = await promisify(execFile)(
      executablePathForSpawn(options.codexPath),
      [
        ...profile ? ["--profile", profile] : [],
        ...options.configOverrides.flatMap((value) => ["--config", value]),
        ...args
      ],
      {
        cwd: options.cwd,
        env: options.env,
        signal: options.signal,
        // The model catalog includes instructions and can exceed 1 MiB.
        maxBuffer: Infinity,
        timeout: 5e3,
        killSignal: "SIGKILL",
        windowsHide: true
      }
    );
    return asRecord(JSON.parse(stdout));
  } catch {
  }
}
async function readWriterModel(options, model) {
  const writer = options.artifactWriter;
  if (!writer || typeof model !== "string") return;
  const catalog = await readCodexJson(
    {
      ...options,
      verifyExecutable: writer.verifyExecutable,
      configOverrides: [
        ...options.configOverrides,
        ...options.providerConfigOverrides ?? []
      ]
    },
    ["debug", "models"]
  );
  options.signal.throwIfAborted();
  if (!Array.isArray(catalog?.models) || !catalog.models.length) return;
  const models = catalog.models.map(asRecord);
  const exact = models.find((entry) => entry?.slug === model);
  if (exact) return exact;
  if (model.includes("/") || models.some(
    (entry) => typeof entry?.slug === "string" && model.startsWith(entry.slug)
  ))
    return;
  return {};
}
function filterExplanation(server) {
  if (Array.isArray(server.disabled_tools) && server.disabled_tools.includes(WORKER_DRAFT_TOOL))
    return "cs_artifacts.disabled_tools excludes the draft tool.";
  if (Array.isArray(server.enabled_tools) && !server.enabled_tools.includes(WORKER_DRAFT_TOOL))
    return "cs_artifacts.enabled_tools does not include the draft tool.";
}

// src/deep-scan/permission-profile-preflight.ts
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createReadStream as createReadStream2 } from "node:fs";
import { open } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";

// package.json
var version = "0.1.161";

// ../scripts/codex_profile.mjs
function isPermissionProfileFallbackWarning(message, profileId) {
  if (typeof message !== "string") return false;
  const prefix = `Configured value for \`permission_profile\` is disallowed by requirements; falling back from \`${profileId}\` to required value \``;
  const warning = message.trim();
  return warning.startsWith(prefix) && warning.endsWith("`.");
}
function profileConfigOverrides(config) {
  return Object.entries(config).filter(([, value]) => value != null).map(([key, value]) => `${key}=${toml(value)}`);
}
function toml(value) {
  if (typeof value === "string" || typeof value === "boolean")
    return JSON.stringify(value).replace(/\u007f/g, "\\u007f");
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) return `[${value.map(toml).join(", ")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value).filter(([, child]) => child != null).map(
      ([key, child]) => `${/^[A-Za-z0-9_-]+$/.test(key) ? key : toml(key)} = ${toml(child)}`
    ).join(", ")}}`;
  }
  throw new Error("Codex config overrides must contain finite TOML values");
}

// src/deep-scan/private-profile.ts
import { randomUUID } from "node:crypto";
import { join as join2 } from "node:path";

// node_modules/.pnpm/smol-toml@1.9.1/node_modules/smol-toml/dist/stringify.js
var BARE_KEY = /^[a-z0-9-_]+$/i;
var HAS_WELLFORMED = !!"".isWellFormed;
function extendedTypeOf(obj) {
  let type = typeof obj;
  if (type === "object") {
    if (Array.isArray(obj))
      return "array";
    if (typeof obj.getUTCDate === "function" && obj instanceof Date)
      return "date";
    if (globalThis.Temporal) {
      if (obj.until) {
        if (obj instanceof Temporal.ZonedDateTime)
          return "temporal/tz+uc";
        if (obj instanceof Temporal.PlainDateTime || obj instanceof Temporal.PlainDate)
          return "temporal/uc";
        if (obj instanceof Temporal.PlainTime || obj instanceof Temporal.Instant)
          return "temporal";
        if (obj instanceof Temporal.PlainYearMonth)
          return "temporal/x";
      } else if (obj.toPlainDate && obj instanceof Temporal.PlainMonthDay || obj.negated && obj instanceof Temporal.Duration) {
        return "temporal/x";
      }
    }
  }
  return type;
}
function isArrayOfTables(obj) {
  for (let i = 0; i < obj.length; i++) {
    if (extendedTypeOf(obj[i]) !== "object")
      return false;
  }
  return obj.length != 0;
}
function formatWellFormedStringUnchecked(s) {
  return JSON.stringify(s).replaceAll("\x7F", "\\u007f");
}
function formatString(s) {
  return formatWellFormedStringUnchecked(HAS_WELLFORMED ? s.toWellFormed() : s);
}
function formatKey(s) {
  if (BARE_KEY.test(s))
    return s;
  if (HAS_WELLFORMED && !s.isWellFormed())
    throw new RangeError("key contains illegal lone surrogates");
  return formatWellFormedStringUnchecked(s);
}
function stringifyValue(val, type, depth, numberAsFloat, strictTemporal) {
  if (depth === 0) {
    throw new Error("Could not stringify the object: maximum object depth exceeded");
  }
  switch (type) {
    // @ts-expect-error -- intentional fallthrough case
    case "number":
      if (isNaN(val))
        return "nan";
      if (val === Infinity)
        return "inf";
      if (val === -Infinity)
        return "-inf";
      if (Number.isInteger(val) && (numberAsFloat || !Number.isSafeInteger(val)))
        return val.toFixed(1);
    case "bigint":
    case "boolean":
    case "temporal":
      return val.toString();
    case "string":
      return formatString(val);
    case "date":
      if (isNaN(val.getTime()))
        throw new TypeError("cannot serialize invalid date");
      return val.toISOString();
    case "object":
      return stringifyInlineTable(val, depth, numberAsFloat, strictTemporal);
    case "array":
      return stringifyArray(val, depth, numberAsFloat, strictTemporal);
    // @ts-expect-error -- intentional fallthrough case
    case "temporal/tz+uc":
      if (strictTemporal) {
        let tz = val.timeZoneId;
        let tzc = tz.charCodeAt(0);
        if (
          // Classic offset
          tzc !== 43 && tzc !== 45 && // Fast pre-check pass; see below for the actually accepted values
          (tzc !== 85 && tzc !== 71 && tzc !== 90 && tzc !== 69 || // UTC and its aliases; Temporal implementations don't all canonicalise unfortunately
          tz !== "UTC" && tz !== "UCT" && tz !== "Universal" && tz !== "Zulu" && // GMT is a TZ but it's for all intents and purposes equivalent to UTC. Safe to downgrade.
          !tz.startsWith("GMT") && tz !== "Greenwich" && // Etc/* are all safe to downgrade to offset (either UTC, GMT, or offset)
          !tz.startsWith("Etc/"))
        ) {
          throw new TypeError("Temporal objects with an IANA timezone are not allowed in Temporal strict mode");
        }
      }
    case "temporal/uc":
      if (strictTemporal && val.calendarId !== "iso8601")
        throw new TypeError("Temporal objects with a non-default calendar are not allowed in Temporal strict mode");
      return val.toString({
        calendarName: "never",
        timeZoneName: "never"
      });
    case "temporal/x":
      throw new TypeError("Unsupported " + val[Symbol.toStringTag]);
  }
}
function stringifyInlineTable(obj, depth, numberAsFloat, strictTemporal) {
  let keys = Object.keys(obj);
  if (keys.length === 0)
    return "{}";
  let res = "{ ";
  for (let i = 0; i < keys.length; i++) {
    let k = keys[i];
    if (i)
      res += ", ";
    res += formatKey(k) + " = " + stringifyValue(obj[k], extendedTypeOf(obj[k]), depth - 1, numberAsFloat, strictTemporal);
  }
  return res + " }";
}
function stringifyArray(array, depth, numberAsFloat, strictTemporal) {
  if (array.length === 0)
    return "[]";
  let res = "[ ";
  for (let i = 0; i < array.length; i++) {
    if (i)
      res += ", ";
    if (array[i] === null || array[i] === void 0) {
      throw new TypeError("arrays cannot contain null or undefined values");
    }
    res += stringifyValue(array[i], extendedTypeOf(array[i]), depth - 1, numberAsFloat, strictTemporal);
  }
  return res + " ]";
}
function stringifyArrayTable(array, key, depth, numberAsFloat, strictTemporal) {
  if (depth === 0) {
    throw new Error("Could not stringify the object: maximum object depth exceeded");
  }
  let res = "";
  for (let i = 0; i < array.length; i++) {
    res += `${res && "\n"}[[${key}]]
`;
    res += stringifyTable(0, array[i], key, depth, numberAsFloat, strictTemporal);
  }
  return res;
}
function stringifyTable(tableKey, obj, prefix, depth, numberAsFloat, strictTemporal) {
  if (depth === 0) {
    throw new Error("Could not stringify the object: maximum object depth exceeded");
  }
  let preamble = "";
  let tables = "";
  let keys = Object.keys(obj);
  for (let i = 0; i < keys.length; i++) {
    let k = keys[i];
    if (obj[k] !== null && obj[k] !== void 0) {
      let type = extendedTypeOf(obj[k]);
      if (type === "symbol" || type === "function") {
        throw new TypeError(`cannot serialize values of type '${type}'`);
      }
      let key = formatKey(k);
      if (type === "array" && isArrayOfTables(obj[k])) {
        tables += (tables && "\n") + stringifyArrayTable(obj[k], prefix ? `${prefix}.${key}` : key, depth - 1, numberAsFloat, strictTemporal);
      } else if (type === "object") {
        let tblKey = prefix ? `${prefix}.${key}` : key;
        tables += (tables && "\n") + stringifyTable(tblKey, obj[k], tblKey, depth - 1, numberAsFloat, strictTemporal);
      } else {
        preamble += key;
        preamble += " = ";
        preamble += stringifyValue(obj[k], type, depth, numberAsFloat, strictTemporal);
        preamble += "\n";
      }
    }
  }
  if (tableKey && (preamble || !tables))
    preamble = preamble ? `[${tableKey}]
${preamble}` : `[${tableKey}]`;
  return preamble && tables ? `${preamble}
${tables}` : preamble || tables;
}
function stringify(obj, { maxDepth = 1e3, numbersAsFloat = false, strictTemporal = false } = {}) {
  if (extendedTypeOf(obj) !== "object") {
    throw new TypeError("stringify can only be called with an object");
  }
  let str = stringifyTable(0, obj, "", maxDepth, numbersAsFloat, strictTemporal);
  if (str[str.length - 1] !== "\n")
    return str + "\n";
  return str;
}

// src/deep-scan/artifacts.ts
import { execFileSync } from "node:child_process";
import { constants as constants3, promises as fs } from "node:fs";
import { userInfo } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";

// src/scan-read-root.ts
import { promisify as promisify2 } from "node:util";
import {
  closeSync,
  constants as constants2,
  createReadStream,
  fstatSync,
  existsSync,
  fchmodSync,
  fsyncSync,
  futimesSync,
  lstatSync,
  mkdirSync,
  openSync,
  read,
  readFile,
  readSync,
  readdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from "node:fs";

// src/windows-path.ts
var SQLITE_WINDOWS_MAX_FILENAME_BYTES = 260 * 4 - 8;

// src/git-worktree.ts
import { isUtf8 } from "node:buffer";
function filterQuery(pattern) {
  const keys = `^(core\\.fsmonitor$|${pattern})`;
  return ["config", "--null", "--get-regexp", keys];
}
var lfsSnapshot = {
  query: [
    "-c",
    "core.fsmonitor=false",
    ...filterQuery("filter\\.lfs\\.(clean|process)$")
  ],
  options: (config) => filterOptions(Buffer.from(config), "snapshot")
};
function filterOptions(config, mode) {
  const options = [];
  const commands = /* @__PURE__ */ new Map();
  for (const record of config.toString("latin1").split("\0")) {
    const split = record.indexOf("\n");
    const key = split < 0 ? record : record.slice(0, split);
    const match = /^(filter\..*)\.(clean|process|smudge)$/s.exec(key);
    if (!match) continue;
    const driver = match[1];
    const bytes = Buffer.from(driver, "latin1");
    if (driver.includes("=") || !isUtf8(bytes))
      throw new Error("Cannot override the configured Git filter.");
    const name = bytes.toString();
    const filter = commands.get(name) ?? {};
    filter[match[2]] = split < 0 ? "" : record.slice(split + 1);
    commands.set(name, filter);
  }
  for (const [name, filter] of commands) {
    const lfs = mode !== "apply" && name === "filter.lfs" && filter.clean === "git-lfs clean -- %f" && (!filter.process || filter.process === "git-lfs filter-process" || filter.process === "git-lfs filter-process --skip");
    if (mode === "snapshot" && !lfs) continue;
    const replacement = lfs ? lfsComparison() : "";
    for (const setting of ["clean=", "process=" + replacement, "smudge="])
      options.push("-c", name + "." + setting);
    if (filter.clean || filter.process || mode === "apply" && filter.smudge)
      options.push("-c", name + ".required=true");
  }
  return options;
}
function lfsComparison() {
  const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'";
  const runtime = process.platform === "win32" ? process.execPath.replaceAll("\\", "/") : process.execPath;
  const script = quote(`(${compareLfs.toString()})()`);
  return `cd / && NODE_OPTIONS= BUN_OPTIONS= ${quote(runtime)} --input-type=commonjs -e ${script}`;
}
function compareLfs() {
  const fs2 = process.getBuiltinModule("node:fs");
  const crypto = process.getBuiltinModule("node:crypto");
  function read2(size) {
    const buffer = Buffer.allocUnsafe(size);
    for (let offset = 0; offset < size; ) {
      const count = fs2.readSync(0, buffer, offset, size - offset, null);
      if (!count) process.exit();
      offset += count;
    }
    return buffer;
  }
  function* packets() {
    for (; ; ) {
      const size = parseInt(read2(4).toString(), 16);
      if (size === 0) return;
      yield read2(size - 4);
    }
  }
  function send(...lines) {
    for (const line of lines) {
      const length = (4 + Buffer.byteLength(line)).toString(16).padStart(4, "0");
      fs2.writeFileSync(1, length + line);
    }
    fs2.writeFileSync(1, "0000");
  }
  const expect = (line) => {
    if (![...packets()].some((packet) => packet.toString() === line + "\n"))
      throw new Error("Unsupported Git filter request");
  };
  expect("version=2");
  send("git-filter-server\n", "version=2\n");
  expect("capability=clean");
  send("capability=clean\n");
  for (; ; ) {
    expect("command=clean");
    const hash = crypto.createHash("sha256");
    let size = 0;
    let text = "";
    for (const packet of packets()) {
      size += packet.length;
      hash.update(packet);
      if (size < 1024) text += packet.toString("latin1");
    }
    const pointer = /^version (?:https:\/\/(?:git-lfs|hawser)\.github\.com\/spec\/v1|http:\/\/git-media\.io\/v\/2)\r?\n(?:ext-[ -~]+\r?\n)*oid sha256:[0-9a-f]{64}\r?\nsize [0-9]+(?:\r?\n)?$/;
    send("status=success\n");
    if (!size) send();
    else if (size < 1024 && pointer.test(text)) send(text);
    else
      send(
        `version https://git-lfs.github.com/spec/v1
oid sha256:${hash.digest("hex")}
size ${size}
`
      );
    send();
  }
}

// src/helpers/inventory-git.ts
import { AsyncLocalStorage } from "node:async_hooks";
import { constants, release, tmpdir } from "node:os";

// src/helpers/inventory-paths.ts
var windows = process.platform === "win32";

// src/helpers/source-preview.ts
var PREVIEW_READ_BYTES = 64 * 1024;

// src/helpers/inventory-git.ts
var nativeImageMagic = new Set(
  process.platform === "darwin" ? [
    4277009102,
    3472551422,
    4277009103,
    3489328638,
    // Mach-O
    3405691582,
    3199925962,
    3405691583,
    3216703178
    // universal binaries
  ] : [2135247942]
);
var macShebang = process.platform === "darwin";
var legacyLinuxShebang = process.platform === "linux" && /^(?:[0-4]\.|5\.0(?:\.|-|$))/u.test(release());
var inventoryViews = new AsyncLocalStorage();
var unavailableGit = {
  status: 127,
  signal: null,
  stdout: Buffer.alloc(0),
  stderr: ""
};

// src/helpers/resolve-security-md.ts
var windows2 = process.platform === "win32";
var [uvMajor, uvMinor = 0] = process.versions.uv.split(".").map(Number);
var endpoint = uvMinor < 50 ? /([\u{10000}\u{10ffff}])/u : /(\u{10ffff})/u;

// src/scan-read-root.ts
var linux = process.platform === "linux";
var windows3 = process.platform === "win32";
var noFollow = process.platform === "darwin" ? 536870912 : constants2.O_NOFOLLOW ?? 0;
var fileFlags = constants2.O_RDONLY | noFollow | (constants2.O_NONBLOCK ?? 0);
var searchDirectoryFlags = (linux ? 2097152 | noFollow : fileFlags) | constants2.O_DIRECTORY;
var exclusive = 268435456;
var temporaryFlags = constants2.O_WRONLY | constants2.O_CREAT | constants2.O_EXCL | (windows3 ? exclusive : 0);
var readChunk = promisify2(read);
var readBytes = promisify2(readFile);
var metadataFields = [
  "dev",
  "ino",
  "mode",
  "uid",
  "gid",
  "size",
  "mtimeNs"
];
var versionFields = [...metadataFields, "ctimeNs", "nlink"];

// src/deep-scan/artifacts.ts
async function writePrivateFile(path, content) {
  await fs.mkdir(dirname(path), { recursive: true });
  const handle = await fs.open(path, "wx", 384);
  try {
    await handle.writeFile(content, "utf8");
    await handle.close();
  } catch (error) {
    await handle.close().catch(() => {
    });
    await fs.rm(path, { force: true });
    throw error;
  }
  return path;
}
var createWindowsProfile = `
$ErrorActionPreference = 'Stop'
$path = $env:PROFILE_PATH
$security = [System.Security.AccessControl.FileSecurity]::new()
$access = [System.Security.AccessControl.AccessControlSections]::Access
$security.SetSecurityDescriptorSddlForm('D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FA;;;OW)')
$file = [IO.FileStream]::new($path, 'CreateNew', [System.Security.AccessControl.FileSystemRights]::FullControl, 'None', 4096, 'None', $security)
try {
  try {
    $actual = $file.GetAccessControl().GetSecurityDescriptorSddlForm($access)
    if (($actual -replace '^D:PAI', 'D:P') -ne $security.GetSecurityDescriptorSddlForm($access)) {
      throw 'Deep Scan requires a Codex home on a volume that supports private file permissions.'
    }
    [Console]::OpenStandardInput().CopyTo($file)
    if ($file.Length -ne [long]$env:PROFILE_BYTES) { throw 'Incomplete worker profile.' }
  } finally { $file.Dispose() }
} catch {
  [IO.File]::Delete($path)
  throw
}
`;
async function writeWorkerProfile(path, content) {
  if (process.platform !== "win32") return writePrivateFile(path, content);
  await fs.mkdir(dirname(path), { recursive: true });
  const system = process.env.SystemRoot;
  const cwd = join(system, "System32/WindowsPowerShell/v1.0");
  const profile = userInfo().homedir;
  execFileSync(
    join(cwd, "powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", createWindowsProfile],
    {
      cwd,
      input: content,
      windowsHide: true,
      env: {
        SystemRoot: system,
        WINDIR: system,
        PATH: join(system, "System32"),
        USERPROFILE: profile,
        LOCALAPPDATA: join(profile, "AppData", "Local"),
        PSModulePath: join(cwd, "Modules"),
        PSModuleAnalysisCachePath: "NUL",
        PROFILE_PATH: path,
        PROFILE_BYTES: String(Buffer.byteLength(content))
      }
    }
  );
  return path;
}

// src/deep-scan/private-profile.ts
function mergeConfigTables(base, override) {
  return Object.fromEntries([
    ...Object.entries(base),
    ...Object.entries(override).map(([key, value]) => {
      const inherited = base[key];
      return [
        key,
        isRecord(inherited) && isRecord(value) ? mergeConfigTables(inherited, value) : value
      ];
    })
  ]);
}
function privateSetting(path, value) {
  const leaf = path.at(-1);
  if (isRecord(value) && leaf !== "set" && leaf !== "headers") {
    let table = {};
    for (const [key, child] of Object.entries(value))
      table = mergeConfigTables(table, privateSetting(key.split("."), child));
    value = table;
  }
  for (const key of path.reverse()) value = { [key]: value };
  return value;
}
function takePrivateProfile(config, workerProfile) {
  let overlay;
  for (const [key, value] of Object.entries(config)) {
    const [root, ...fields] = key.replace(new RegExp("^\\p{White_Space}+|\\p{White_Space}+$", "gu"), "").split(".");
    if (root === "environment") {
      delete config[key];
      continue;
    }
    if (workerProfile && (root === "model_providers" || root === "mcp_servers")) {
      delete config[key];
      continue;
    }
    if (root === "shell_environment_policy" || root === "otel") {
      const table = isRecord(value) && Object.entries(value).some(
        ([name, item]) => name.includes(".") || isRecord(item)
      );
      if (!table && !fields.length) continue;
    } else if (root === "openai_base_url" || root === "chatgpt_base_url") {
      if (typeof value !== "string" || !/[?@#]/u.test(value)) continue;
    } else continue;
    overlay = mergeConfigTables(
      overlay ?? workerProfile ?? {},
      privateSetting([root, ...fields], value)
    );
    delete config[key];
  }
  return overlay;
}
async function createTemporaryProfile(home, settings, role) {
  const name = `codex_security_${role}_${randomUUID()}`;
  const path = join2(home, name + ".config.toml");
  await writeWorkerProfile(path, stringify(settings));
  return { name, path };
}

// src/deep-scan/permission-profile-preflight.ts
var DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID = "codex_security_deep_scan_worker";
async function readDeepScanRuntimeConfig(options, inspect) {
  return withPreflightClient(options, async (client) => {
    const response = await client.request("config/read", {
      cwd: options.configCwd ?? options.cwd,
      includeLayers: false
    });
    let config = asRecord(response.config);
    if (!config) throw malformedPreflightError(options.context);
    if (options.plugin) {
      const detail = await client.request("plugin/read", options.plugin).catch(() => void 0);
      options.signal.throwIfAborted();
      const plugin = asRecord(detail?.plugin);
      const summary = asRecord(plugin?.summary);
      const servers = plugin?.mcpServers;
      if (summary?.installed !== true || summary.enabled !== true || !Array.isArray(servers) || !servers.every((name) => typeof name === "string"))
        return void 0;
      config = {
        ...config,
        mcp_servers: {
          ...Object.fromEntries(servers.map((name) => [name, {}])),
          ...asRecord(config.mcp_servers)
        }
      };
    }
    if (!inspect) return config;
    return inspect(config, async (serverName) => {
      const match = await client.mcpServerStatus(serverName).catch(() => void 0);
      options.signal.throwIfAborted();
      const tools = asRecord(match?.tools);
      return match?.toolsError === null && tools !== void 0 && Object.keys(tools).length === 0;
    });
  });
}
async function readDeepScanRuntimeConfigWithOrigins(options) {
  return withPreflightClient(
    options,
    (client) => client.request("config/read", { cwd: options.cwd, includeLayers: true })
  );
}
async function workerTurnWasRefused(options, threadId, failure) {
  return withPreflightClient(options, async (client) => {
    const { data } = await client.request("thread/turns/list", {
      threadId,
      limit: 1
    });
    const turn = Array.isArray(data) ? asRecord(data[0]) : void 0;
    if (turn?.status !== "failed") return false;
    if (failure.turnId !== void 0 ? turn.id !== failure.turnId : typeof turn.startedAt !== "number" || turn.startedAt < failure.startedAt)
      return false;
    const error = asRecord(turn.error);
    if (error?.message !== failure.message) return false;
    return error.codexErrorInfo === "cyberPolicy" || error.codexErrorInfo === "bioPolicy" || error.codexErrorInfo === "inferenceHookDenied" || // Native token refresh failed. A generic HTTP 401 has httpConnectionFailed.
    error.codexErrorInfo === "unauthorized" || error.codexErrorInfo === "misalignmentPolicyViolation";
  });
}
async function readDeepScanParentTurn(options) {
  return withPreflightClient(options, async (client) => {
    let response;
    try {
      response = await client.request("thread/read", {
        threadId: options.parentTurn.threadId,
        includeTurns: false
      });
    } catch (error) {
      const nativeError = asRecord(
        error instanceof Error ? error.cause : void 0
      );
      if (nativeError?.code === -32600 && nativeError.message === `thread not loaded: ${options.parentTurn.threadId}`)
        return void 0;
      throw error;
    }
    const thread = asRecord(response.thread);
    if (thread?.id !== options.parentTurn.threadId || typeof thread.path !== "string")
      return void 0;
    return readParentRollout(
      thread.path,
      options.parentTurn,
      options.watchRefusal
    );
  });
}
async function readParentRollout(path, { threadId, turnId }, watchRefusal = false) {
  let position = 0;
  let identity;
  let replaying = false;
  let context;
  let outcome;
  async function refresh(initial = false) {
    let file;
    try {
      file = await open(path, "r");
      const { dev, ino, size } = await file.stat();
      const id = `${dev}:${ino}`;
      identity ??= id;
      if (identity !== id || size < position) return;
      let incomplete = false;
      let malformed;
      if (size > position)
        for await (const line of file.readLines({
          start: position,
          end: size - 1,
          autoClose: false
        })) {
          if (!line.trim()) continue;
          let entry;
          try {
            entry = asRecord(JSON.parse(line));
            incomplete = false;
          } catch (error) {
            if (initial && !context) malformed ??= error;
            incomplete = true;
            continue;
          }
          const payload = asRecord(entry?.payload);
          if (entry?.type === "session_meta")
            replaying = payload?.id !== threadId;
          if (payload?.turn_id !== turnId) continue;
          if (entry?.type === "event_msg" && payload.type === "task_started")
            replaying = false;
          if (replaying) continue;
          if (entry?.type === "turn_context") {
            context ??= payload;
            if (!watchRefusal) return;
          }
          if (!context || !watchRefusal || entry?.type !== "event_msg")
            continue;
          if (payload.type === "task_complete")
            return parentPolicyRefusal(payload.error);
          if (payload.type === "turn_aborted") return;
        }
      if (malformed && !context) throw malformed;
      if (!incomplete) position = size;
    } catch (error) {
      if (initial && !context) throw error;
    } finally {
      await file?.close();
    }
    outcome = void 0;
  }
  outcome = refresh(true);
  await outcome;
  const program = context?.cyber_access_program;
  return {
    // Only a matching turn can tell us the host left selection to the server.
    useServerDefault: context !== void 0 && program == null,
    cyberAccessProgram: typeof program === "string" ? program : void 0,
    readRefusal: watchRefusal ? () => outcome ??= refresh() : void 0
  };
}
async function prepareCliDeepScanSession(options) {
  return withPreflightClient(options, async (client) => {
    const response = await client.request("thread/start", {
      cwd: options.cwd,
      threadSource: "security_scan",
      ephemeral: false
    });
    const thread = asRecord(response.thread);
    if (typeof thread?.id !== "string" || typeof thread.path !== "string" || typeof response.model !== "string") {
      throw new Error("Codex did not return the owning Deep Scan session.");
    }
    await client.request("thread/inject_items", {
      threadId: thread.id,
      items: [
        {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: options.prompt }]
        }
      ]
    });
    let permissionProfile;
    const input = createReadStream2(thread.path, { encoding: "utf8" });
    const lines = createInterface({ input, crlfDelay: Infinity });
    try {
      for await (const line of lines) {
        if (!line.trim()) continue;
        const entry = asRecord(JSON.parse(line));
        if (entry?.type === "turn_context") {
          permissionProfile = asRecord(entry.payload)?.permission_profile;
        }
      }
    } finally {
      lines.close();
      input.destroy();
    }
    if (permissionProfile === void 0) {
      throw new Error(
        "Codex did not persist the Deep Scan session's effective permissions."
      );
    }
    return {
      threadId: thread.id,
      model: response.model,
      ...typeof response.reasoningEffort === "string" ? { reasoningEffort: response.reasoningEffort } : {},
      permissionProfile
    };
  });
}
async function preflightDeepScanWorkerPermissionProfile(options) {
  const writer = options.artifactWriter;
  const probe = writer ? withWriter(options, writer.registration) : options;
  return withPreflightClient(probe, async (client) => {
    const configResponse = await client.request("config/read", {
      cwd: options.cwd,
      includeLayers: !!writer
    });
    if (!await client.workerProfileAllowed(options.cwd)) {
      const requirements = await client.readConfigRequirementsForClassification();
      throw existingAllowlistExcludesProfile(requirements) ? disallowedProfileAllowlistError(options.context) : managedPolicyRejectedError(options.context);
    }
    const config = verifiedWorkerConfig(options, configResponse);
    const model = options.worker?.model || (typeof config.model === "string" ? config.model : void 0);
    const approvals = options.worker && workerApprovals(
      await client.request("configRequirements/read"),
      config.approvals_reviewer,
      model
    );
    const writerUnavailable = await checkWorkerWriter(
      client,
      options,
      configResponse,
      model
    );
    const account = !writerUnavailable && options.allowOpenAiApiKeyFallback && config.forced_login_method !== "chatgpt" ? await client.request("account/read", { refreshToken: false }) : void 0;
    return {
      approvals,
      hasDaybreakSetting: config.daybreak != null || asRecord(config.features)?.cli_daybreak != null,
      mcpServerNames: Object.keys(asRecord(config.mcp_servers) ?? {}),
      writerUnavailable,
      useOpenAiApiKey: account?.requiresOpenaiAuth === true && account.account === null
    };
  });
}
function requirementList(value) {
  if (value == null) return;
  if (!Array.isArray(value)) throw malformedPreflightError();
  return value;
}
function workerApprovals(response, reviewer, model) {
  const requirements = asRecord(response.requirements);
  if (!requirements && response.requirements !== null)
    throw malformedPreflightError();
  const policies = requirementList(requirements?.allowedApprovalPolicies);
  const reviewers = requirementList(requirements?.allowedApprovalsReviewers);
  const requiredModels = requirementList(
    asRecord(requirements?.autoReview)?.requiredOnModels
  );
  if (!policies || policies.includes("never")) {
    if (reviewers?.length && !reviewers.includes(reviewer))
      return { approval_policy: "never", approvals_reviewer: reviewers[0] };
    return { approval_policy: "never" };
  }
  const modelAllowsUser = !requiredModels?.length || model && !requiredModels.includes(model.replace(/^[\w-]+\//u, ""));
  if (policies.includes("on-request") && (reviewers == null || reviewers.includes("user")) && modelAllowsUser)
    return { approval_policy: "on-request", approvals_reviewer: "user" };
  throw new DeepScanNonRetryableError(
    `Deep Scan cannot start a read-only worker under the managed approval settings. Workers need approval_policy="never" or "on-request" with approvals_reviewer="user" so execution cannot approve extra permissions. Allowed policies: ${JSON.stringify(policies)}. ` + (reviewers ? `Allowed reviewers: ${JSON.stringify(reviewers)}. ` : "") + (modelAllowsUser ? "" : "Could not confirm that the model permits user review. ") + "Ask your Codex administrator to review these settings or use a Standard scan."
  );
}
function withWriter(options, registration) {
  const mcp_servers = { cs_artifacts: registration };
  return {
    ...options,
    configOverrides: [
      ...options.configOverrides,
      ...profileConfigOverrides({ mcp_servers })
    ]
  };
}
async function checkWorkerWriter(client, options, response, model) {
  const writer = options.artifactWriter;
  if (!writer) return;
  options.signal.throwIfAborted();
  const { filters, unavailable } = await effectiveWriterSettings(
    response,
    writer.profileSettings,
    () => readWriterModel(options, model)
  );
  if (unavailable) return unavailable;
  if (!Object.keys(filters).length) return checkWriterCatalog(client);
  await writer.verifyExecutable();
  return withPreflightClient(
    withWriter(options, { ...writer.registration, ...filters }),
    checkWriterCatalog
  );
}
async function checkWriterCatalog(client) {
  const writer = await client.mcpServerStatus("cs_artifacts");
  if (typeof writer?.toolsError === "string")
    throw new Error(
      `Deep Scan could not load cs_artifacts tools: ${writer.toolsError}`
    );
  const tools = asRecord(writer?.tools);
  if (writer && !tools)
    throw new Error("Codex returned an invalid cs_artifacts tool catalog.");
  return tools && Object.hasOwn(tools, WORKER_DRAFT_TOOL) ? void 0 : "missing";
}
async function withPreflightClient(options, operation) {
  if (options.signal.aborted)
    throw abortError(options.signal.reason, options.context);
  const client = new AppServerPreflightClient(options);
  try {
    await client.initialize();
    return await operation(client);
  } catch (error) {
    await client.close();
    const stderr = client.stderrText;
    if (error instanceof Error && stderr)
      Object.defineProperty(error, "message", {
        value: error.message + "\n" + stderr,
        writable: true,
        configurable: true,
        enumerable: false
      });
    throw error;
  } finally {
    await client.close();
  }
}
var AppServerPreflightClient = class {
  constructor(options) {
    this.options = options;
    const args = [
      ...options.appServerArgs ?? options.commandArgs ?? []
    ];
    if (options.appServerArgs === void 0) {
      for (const override of options.configOverrides) {
        args.push("--config", override);
      }
      for (const override of options.providerConfigOverrides ?? []) {
        args.push("--config", override);
      }
      args.push("app-server", "--stdio");
      if (options.configCwd !== void 0) args.push("--cd", options.configCwd);
    }
    this.child = spawn(executablePathForSpawn(options.codexPath), args, {
      cwd: options.cwd,
      ...options.env === void 0 ? {} : { env: options.env },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true
    });
    this.childClose = new Promise((resolve2) => {
      this.child.once("close", () => {
        this.childClosed = true;
        resolve2();
      });
    });
    this.child.stderr.on("data", (chunk) => this.stderr.push(chunk));
    this.stdoutLines = createInterface({
      input: this.child.stdout,
      crlfDelay: Infinity
    });
    this.stdoutLines.on("line", (line) => this.consumeStdoutLine(line));
    this.stdoutLines.on("error", this.onStdioError);
    this.child.stdin.on("error", this.onStdioError);
    this.child.on("error", (error) => {
      this.fail(codexExecutableStartError(options, error));
    });
    this.child.on("close", (code, signal) => {
      if (!this.closed) {
        this.fail(codexExecutableExitError(options, code, signal));
      }
    });
    const onAbort = () => {
      this.fail(abortError(options.signal.reason, options.context));
      this.stopChild();
    };
    options.signal.addEventListener("abort", onAbort, { once: true });
    this.removeAbortListener = () => options.signal.removeEventListener("abort", onAbort);
  }
  options;
  child;
  childClose;
  stdoutLines;
  pending;
  nextId = 1;
  stderr = [];
  terminalError;
  closed = false;
  childClosed = false;
  removeAbortListener;
  onStdioError = (error) => {
    const failure = codexExecutableStdioError(this.options);
    failure.message += "\n" + error.message;
    this.fail(failure);
  };
  get stderrText() {
    return Buffer.concat(this.stderr).toString("utf8");
  }
  async initialize() {
    await this.request("initialize", {
      clientInfo: {
        name: "codex_security_deep_scan",
        title: "Codex Security Deep Scan",
        version
      },
      capabilities: { experimentalApi: true }
    });
    if (this.terminalError) throw this.terminalError;
    this.write({ jsonrpc: "2.0", method: "initialized", params: {} });
  }
  async mcpServerStatus(serverName) {
    const result = await this.request("mcpServerStatus/list", {
      serverName,
      detail: "toolsAndAuthOnly"
    });
    this.options.signal.throwIfAborted();
    if (!Array.isArray(result.data))
      throw malformedPreflightError(this.options.context);
    return result.data.map(asRecord).find((entry) => entry?.name === serverName);
  }
  async workerProfileAllowed(cwd) {
    const matches = [];
    const seenCursors = /* @__PURE__ */ new Set();
    let cursor;
    while (true) {
      const result = await this.request("permissionProfile/list", {
        cwd,
        ...cursor === void 0 ? {} : { cursor }
      });
      const data = result.data;
      if (!Array.isArray(data))
        throw malformedPreflightError(this.options.context);
      for (const value of data) {
        const entry = asRecord(value);
        if (!entry || typeof entry.id !== "string") {
          throw malformedPreflightError(this.options.context);
        }
        if (typeof entry.allowed !== "boolean")
          throw malformedPreflightError(this.options.context);
        if (entry.id === DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID)
          matches.push(entry.allowed);
      }
      const nextCursor = result.nextCursor;
      if (nextCursor === null) break;
      if (typeof nextCursor !== "string" || nextCursor.length === 0 || seenCursors.has(nextCursor)) {
        throw malformedPreflightError(this.options.context);
      }
      seenCursors.add(nextCursor);
      cursor = nextCursor;
    }
    if (matches.length !== 1)
      throw malformedPreflightError(this.options.context);
    return matches[0];
  }
  /**
   * Classification is best effort after the catalog already rejected the
   * profile. An older runtime may not expose this API; that is still a safe
   * generic managed-policy rejection, not a reason to guess at remediation.
   */
  async readConfigRequirementsForClassification() {
    try {
      return await this.request("configRequirements/read");
    } catch (error) {
      if (this.options.signal.aborted || isAbortError(error)) throw error;
      return void 0;
    }
  }
  request(method, params) {
    if (this.terminalError) return Promise.reject(this.terminalError);
    const id = this.nextId++;
    return new Promise((resolve2, reject) => {
      this.pending = { id, method, resolve: resolve2, reject };
      this.write({
        jsonrpc: "2.0",
        id,
        method,
        ...params === void 0 ? {} : { params }
      });
    });
  }
  async close() {
    this.closed = true;
    this.removeAbortListener();
    this.stopChild();
    if (this.childClosed) return;
    const forcedTermination = setTimeout(() => {
      if (this.child.exitCode === null && this.child.signalCode === null) {
        this.child.kill("SIGKILL");
      }
      this.child.stdin.destroy();
      this.child.stdout.destroy();
      this.child.stderr.destroy();
    }, 1e3);
    try {
      await this.childClose;
    } finally {
      clearTimeout(forcedTermination);
    }
  }
  write(message) {
    if (!this.child.stdin.writable) {
      this.fail(codexExecutableStdioError(this.options));
      return;
    }
    this.child.stdin.write(`${JSON.stringify(message)}
`, (error) => {
      if (error) this.onStdioError(error);
    });
  }
  consumeStdoutLine(line) {
    if (this.terminalError || line.trim().length === 0) return;
    let value;
    try {
      value = JSON.parse(line);
    } catch {
      this.fail(malformedPreflightError(this.options.context));
      return;
    }
    const message = asRecord(value);
    if (!message) {
      this.fail(malformedPreflightError(this.options.context));
      return;
    }
    const id = message.id;
    if (typeof id !== "number") {
      return;
    }
    const pending = this.pending;
    if (!pending || pending.id !== id) {
      this.fail(malformedPreflightError(this.options.context));
      return;
    }
    this.pending = void 0;
    if (message.error !== void 0) {
      pending.reject(
        jsonRpcPreflightError(this.options, pending.method, message.error)
      );
      return;
    }
    const result = asRecord(message.result);
    if (!result) {
      pending.reject(malformedPreflightError(this.options.context));
      return;
    }
    pending.resolve(result);
  }
  fail(error) {
    if (this.terminalError) return;
    this.terminalError = error;
    this.pending?.reject(error);
    this.pending = void 0;
  }
  stopChild() {
    this.stdoutLines.close();
    if (!this.child.stdin.destroyed) this.child.stdin.end();
    if (this.child.exitCode === null && this.child.signalCode === null) {
      this.child.kill("SIGTERM");
    }
  }
};
function verifiedWorkerConfig(options, configResponse) {
  const config = asRecord(configResponse.config);
  const permissions = asRecord(config?.permissions);
  const actualProfile = asRecord(
    permissions?.[DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID]
  );
  if (!actualProfile || typeof config?.default_permissions !== "string")
    throw malformedPreflightError(options.context);
  if (config.default_permissions !== DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID) {
    throw profileNotSelectedError(options.context);
  }
  const expectedProfile = comparableProfile(options.expectedProfile);
  const actualWithoutDescription = comparableProfile(actualProfile);
  if (!isDeepStrictEqual(actualWithoutDescription, expectedProfile)) {
    throw profileCollisionError(options.context);
  }
  return config;
}
function existingAllowlistExcludesProfile(response) {
  if (!response || !Object.hasOwn(response, "requirements")) return false;
  const requirements = asRecord(response.requirements);
  if (!requirements || !Object.hasOwn(requirements, "allowedPermissionProfiles"))
    return false;
  const allowlist = asRecord(requirements.allowedPermissionProfiles);
  if (!allowlist) return false;
  if (Object.values(allowlist).some((value) => typeof value !== "boolean"))
    return false;
  return allowlist[DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID] !== true;
}
function comparableProfile(value) {
  const { description: _description, ...rest } = stripNullObjectFields(
    value
  );
  return rest;
}
function stripNullObjectFields(value) {
  if (Array.isArray(value))
    return value.map((entry) => stripNullObjectFields(entry));
  const object = asRecord(value);
  if (!object) return value;
  return Object.fromEntries(
    Object.entries(object).filter(([, entry]) => entry !== null).map(([key, entry]) => [key, stripNullObjectFields(entry)])
  );
}
function disallowedProfileAllowlistError(context) {
  return new DeepScanNonRetryableError(
    `${subject(context)} cannot safely start a read-only worker because organization policy does not allow the required \`${DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID}\` permission profile. Ask your Codex administrator to define this read-only stub in a normal config layer:

[permissions.${DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID}]
extends = ":read-only"

and add this entry to your existing allowlist in requirements.toml:

[allowed_permission_profiles]
${DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID} = true

${subject(context)} did not run.`
  );
}
function managedPolicyRejectedError(context) {
  return new DeepScanNonRetryableError(
    `${subject(context)} cannot safely start a read-only worker because managed Codex policy rejected the required \`${DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID}\` permission profile. Ask your Codex administrator to review the managed permission, sandbox, and filesystem requirements. ${subject(context)} did not run.`
  );
}
function profileNotSelectedError(context) {
  return new DeepScanNonRetryableError(
    `${subject(context)} cannot safely start a read-only worker because Codex did not select the required \`${DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID}\` permission profile. Ask your Codex administrator to allow that profile for ${subject(context)}. ${subject(context)} did not run.`
  );
}
function profileCollisionError(context) {
  return new DeepScanNonRetryableError(
    `${subject(context)} cannot safely start a read-only worker because existing Codex configuration changes the reserved \`${DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID}\` permission profile. Ask your Codex administrator to keep the normal-config \`[permissions.${DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID}]\` stub limited to \`extends = ":read-only"\`; ${subject(context)} supplies its deny rules at runtime. ${subject(context)} did not run.`
  );
}
function failedOperation(context) {
  if (context === "scan-catalog")
    return "Could not read the scan model catalog";
  return context === "parent-config" ? "Could not read the Deep Scan parent configuration" : `${subject(context)} cannot safely verify its read-only worker permission profile`;
}
function malformedPreflightError(context) {
  return new Error(
    context === "parent-config" || context === "scan-catalog" ? `${failedOperation(context)}. Codex returned an invalid app-server response.` : `${failedOperation(context)} with this Codex configuration. ${subject(context)} did not run.`
  );
}
function executableFailurePrefix(options) {
  return `${failedOperation(options.context)} because the selected Codex executable ${JSON.stringify(options.codexPath)}`;
}
function jsonRpcPreflightError(options, method, value) {
  const error = asRecord(value);
  const code = typeof error?.code === "number" && Number.isFinite(error.code) ? error.code : void 0;
  const api = JSON.stringify(method);
  const prefix = executableFailurePrefix(options);
  const message = typeof error?.message === "string" ? error.message : void 0;
  const suffix = `${subject(options.context)} did not run.` + (message === void 0 ? "" : "\n" + message);
  if (code === -32601)
    return new DeepScanNonRetryableError(
      `${prefix} does not support the required ${api} API. Update the Codex installation at that path (the desktop app if it is bundled, otherwise the selected CLI) and retry. ${suffix}`
    );
  const detail = code === void 0 ? "" : ` (JSON-RPC code ${code})`;
  const configError = method === "config/read" && code === -32603 ? message ?? "" : "";
  const typeMismatch = configError.startsWith(
    "invalid configuration: invalid type: "
  );
  const duplicateKey = /^failed to read configuration layers: .+:\d+:\d+: duplicate key$/u.test(
    configError
  );
  const advice = typeMismatch ? "Check the setting's type against the selected Codex version. Update that installation if the setting requires a newer version." : "Check the Codex configuration and retry.";
  const Failure = typeMismatch || duplicateKey ? DeepScanNonRetryableError : Error;
  return new Failure(
    `${prefix} returned an error for ${api}${detail}. ${advice} ${suffix}`,
    { cause: value }
  );
}
function codexExecutableStartError(options, error) {
  const code = "code" in error ? error.code : void 0;
  const codeDetail = typeof code === "string" && /^[A-Z0-9_]+$/u.test(code) ? ` (${code})` : "";
  const message = codexExecutableFailureMessage(
    options,
    "could not start" + codeDetail
  );
  return new Error(message + "\n" + error.message, { cause: error });
}
function codexExecutableExitError(options, code, signal) {
  const operation = options.context === "parent-config" || options.context === "scan-catalog" ? "the configuration read" : "permission-profile verification";
  const detail = code !== null ? `exited before ${operation} completed with code ${code}` : signal !== null ? `was terminated before ${operation} completed by signal ${signal}` : `exited before ${operation} completed`;
  return new Error(codexExecutableFailureMessage(options, detail));
}
function codexExecutableStdioError(options) {
  return new Error(
    codexExecutableFailureMessage(
      options,
      "could not exchange app-server JSON-RPC over stdio"
    )
  );
}
function codexExecutableFailureMessage(options, detail) {
  const { context, codexPath } = options;
  if (context === "parent-config" || context === "scan-catalog")
    return `${failedOperation(context)}. Codex executable ${JSON.stringify(codexPath)} ${detail}.`;
  return `${executableFailurePrefix(options)} ${detail}. Check that the named executable runs with --version, and check CODEX_CLI_PATH/PATH, then retry. ${subject(context)} did not run.`;
}
function deepScanPermissionProfileFallbackError(message, approvals) {
  if (typeof message !== "string") return;
  if (isPermissionProfileFallbackWarning(
    message,
    DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID
  ))
    return new DeepScanNonRetryableError(
      `Deep Scan stopped a worker because organization policy rejected the required \`${DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID}\` permission profile after the turn started. The worker was stopped and its results were discarded. Ask your Codex administrator to define this read-only stub in a normal config layer:

[permissions.${DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID}]
extends = ":read-only"

and add this entry to your existing allowlist in requirements.toml:

[allowed_permission_profiles]
${DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID} = true
${message}`
    );
  if (!approvals) return;
  const fallback = /^Configured value for `(approval_policy|approvals_reviewer)` is disallowed by requirements; falling back to required value (.+?)\. Details: /u.exec(
    message
  );
  if (!fallback) return;
  const [, field, value] = fallback;
  if (field === "approval_policy" && value === "Never") return;
  if (field === "approvals_reviewer" && (approvals.approval_policy === "never" || value === "User"))
    return;
  return new DeepScanNonRetryableError(
    "Deep Scan stopped a worker and discarded its results because managed approval settings changed after preflight. Check the approval policy and reviewer with your Codex administrator.\n" + message
  );
}
function subject(context) {
  if (context === "scan-catalog") return "The scan";
  return context === "helper" ? "Read-only Codex helper" : "Deep Scan";
}
function isAbortError(error) {
  return error instanceof Error && error.name === "AbortError";
}
function abortError(reason, context) {
  if (reason instanceof Error) return reason;
  return new DOMException(
    context === "scan-catalog" ? "Scan model catalog read aborted." : context === "parent-config" ? "Deep Scan parent configuration read aborted." : "Deep Scan worker permission profile preflight aborted.",
    "AbortError"
  );
}
export {
  DEEP_SCAN_WORKER_PERMISSION_PROFILE_ID,
  createTemporaryProfile,
  deepScanPermissionProfileFallbackError,
  preflightDeepScanWorkerPermissionProfile,
  prepareCliDeepScanSession,
  readDeepScanParentTurn,
  readDeepScanRuntimeConfig,
  readDeepScanRuntimeConfigWithOrigins,
  takePrivateProfile,
  withPreflightClient,
  workerTurnWasRefused
};
/*! Bundled license information:

smol-toml/dist/error.js:
smol-toml/dist/primitive.js:
smol-toml/dist/date.js:
smol-toml/dist/extract.js:
smol-toml/dist/util.js:
smol-toml/dist/struct.js:
smol-toml/dist/parse.js:
smol-toml/dist/stringify.js:
smol-toml/dist/index.js:
  (*!
   * Copyright (c) Squirrel Chat et al., All rights reserved.
   * SPDX-License-Identifier: BSD-3-Clause
   *
   * Redistribution and use in source and binary forms, with or without
   * modification, are permitted provided that the following conditions are met:
   *
   * 1. Redistributions of source code must retain the above copyright notice, this
   *    list of conditions and the following disclaimer.
   * 2. Redistributions in binary form must reproduce the above copyright notice,
   *    this list of conditions and the following disclaimer in the
   *    documentation and/or other materials provided with the distribution.
   * 3. Neither the name of the copyright holder nor the names of its contributors
   *    may be used to endorse or promote products derived from this software without
   *    specific prior written permission.
   *
   * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
   * ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
   * WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
   * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
   * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
   * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
   * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
   * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
   * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
   * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
   *)
*/
