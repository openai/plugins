---
name: setup
description: |
  Install, configure, repair, or verify OpenBrowser for the first time.
  Configures the keyless CLI and local MCP server. Provider keys apply only to optional Agent runs.
  Trigger when the user asks to: install OpenBrowser, set up OpenBrowser,
  configure the MCP server, install the CLI, set up browser profiles,
  install the plugin skills, verify a browser, or repair a broken install.
allowed-tools:
  - Bash(openbrowser-ai:*)
  - Bash(uv:*)
  - Bash(uvx:*)
  - Bash(python3:*)
  - Bash(pip:*)
  - Bash(pipx:*)
  - Bash(npm:*)
  - Bash(npx:*)
  - Bash(claude:*)
  - Bash(curl:*)
  - Bash(irm:*)
  - Read
  - Write
  - Edit
  - mcp__plugin_openbrowser_openbrowser__create_context
  - mcp__plugin_openbrowser_openbrowser__execute_code
  - mcp__plugin_openbrowser_openbrowser__get_status
  - mcp__plugin_openbrowser_openbrowser__reset_browser
  - mcp__plugin_openbrowser_openbrowser__close_context
  - mcp__plugin_openbrowser_openbrowser__web_search
  - mcp__plugin_openbrowser_openbrowser__scrape_web
---

# OpenBrowser Setup

<!-- toc:start -->
## Contents

- [1. Rules](#1-rules)
- [2. Step 1 -- Inspect the machine](#2-step-1----inspect-the-machine)
- [3. Step 2 -- Install or upgrade OpenBrowser](#3-step-2----install-or-upgrade-openbrowser)
  - [3.1. Native web search](#31-native-web-search)
  - [3.2. Fast CLI paths](#32-fast-cli-paths)
- [4. Step 3 -- Inspect and repair config](#4-step-3----inspect-and-repair-config)
- [5. Step 4 -- Configure MCP](#5-step-4----configure-mcp)
- [6. Step 5 -- Install the skills](#6-step-5----install-the-skills)
- [7. Step 6 -- Understand the profiles](#7-step-6----understand-the-profiles)
- [8. Step 7 -- Verify a real browser](#8-step-7----verify-a-real-browser)
- [9. Step 8 -- Report](#9-step-8----report)
- [10. Chrome extension workspace](#10-chrome-extension-workspace)

<!-- toc:end -->

Use this skill once per machine or project. It installs the CLI and browser, configures the MCP server and profiles, installs the plugin skills, and verifies a real browser session.

## 1. Rules

- Never print API keys, cookies, proxy credentials, or storage-state contents. Report only whether a key is set.
- Prefer `uv`, then `pipx`, then `pip`.
- Python 3.12 or newer is required.
- Use `openbrowser-ai -c` for CLI verification and `openbrowser-ai --mcp` for the installed MCP server.
- For stateful MCP calls, create a context and pass its `context_id`. Call `close_context` when finished. The stateless `web_search` tool needs no context. Its fast path is browserless; a keyless provider miss uses one headless Bing fallback.
- Verify with a temporary socket and profile. Never stop a user daemon that this setup did not start.
- Do not install optional provider packages unless the user wants that provider.

## 2. Step 1 -- Inspect the machine

```bash
openbrowser-ai --version 2>/dev/null || true
openbrowser-ai web-search --help 2>/dev/null || true
command -v uv || true
command -v pipx || true
python3 --version
```

Run `openbrowser-ai web-search --help`. A successful command confirms the native web-search path. When the command fails, upgrade the CLI.
Always run `openbrowser-ai install` to repair Chromium.
If Python is below 3.12, install a supported Python. Then repeat this step.

## 3. Step 2 -- Install or upgrade OpenBrowser

Preferred:

```bash
uv tool install --upgrade openbrowser-ai
```

With optional providers and the interactive CLI:

```bash
uv tool install --upgrade "openbrowser-ai[all]"
```

Fallbacks:

```bash
pipx install openbrowser-ai || pipx upgrade openbrowser-ai
python3 -m pip install --user --upgrade openbrowser-ai
```

Prefer a package manager when one is available. `uv tool install --upgrade openbrowser-ai` and `pipx install openbrowser-ai` do not execute a remote script.

To review the installer before running it:

```bash
# macOS / Linux
curl -fsSL https://raw.githubusercontent.com/billy-enrizky/openbrowser-ai/main/install.sh -o /tmp/openbrowser-install.sh
less /tmp/openbrowser-install.sh
sh /tmp/openbrowser-install.sh
```

```powershell
# Windows PowerShell
Invoke-WebRequest https://raw.githubusercontent.com/billy-enrizky/openbrowser-ai/main/install.ps1 -OutFile "$env:TEMP\openbrowser-install.ps1"
Get-Content "$env:TEMP\openbrowser-install.ps1"
& "$env:TEMP\openbrowser-install.ps1"
```

For a pinned release asset, download it and compare its SHA-256 with the release asset digest:

```bash
gh release download v0.1.181 --repo billy-enrizky/openbrowser-ai --pattern install.sh --dir /tmp/openbrowser-install
sha256sum /tmp/openbrowser-install/install.sh
gh release view v0.1.181 --repo billy-enrizky/openbrowser-ai --json assets --jq '.assets[] | select(.name=="install.sh") | .digest'
sh /tmp/openbrowser-install/install.sh
```

The v0.1.181 asset digests are `sha256:50a894bd222522bdec8c67694d55c18d3b2f989e105726ece5f2ef39ac80a819` for `install.sh` and `sha256:1672b49ada56de3f6c48aceb03a46d133674a60fe2f9ffa5d86b5cf6015c4b2b` for `install.ps1`. Use the digest for the release you install.

The one-line convenience form remains available:

```bash
curl -fsSL https://raw.githubusercontent.com/billy-enrizky/openbrowser-ai/main/install.sh | sh
```

```powershell
irm https://raw.githubusercontent.com/billy-enrizky/openbrowser-ai/main/install.ps1 | iex
```

Pass `--no-browser` to either installer to skip Chromium installation. This installer flag is separate from the `scrape --no-browser` mode. If `install.sh` falls back to pip, pass `--local` to request a user install.

Install or repair Chromium:

```bash
openbrowser-ai install
```

`openbrowser-ai install` uses `uvx playwright install chromium`. If `uvx` is unavailable, install uv first or run `python3 -m playwright install chromium` with the interpreter that owns the OpenBrowser install. The MCP command also uses `openbrowser-ai --mcp`, so it does not require uvx at runtime.

### 3.1. Native web search

The base OpenBrowser package includes the DDGS client at `openbrowser.web_search` plus a relevance-checked, deadline-bounded provider fallback. Do not install DDGS separately and do not shell out to a `ddgs` CLI. The `web-search` command is browserless on the fast path; a keyless provider miss starts one headless Bing fallback. Set `OPENBROWSER_WEB_SEARCH_BROWSER_FALLBACK=0` to keep it browserless on every path; a miss then returns an empty list.

OpenBrowser `0.1.268` provides the canonical `web-search` command. To make it available in your shell, run `uv tool install --upgrade openbrowser-ai`. For a one-off run, use `uvx openbrowser-ai web-search "OpenBrowser MCP docs"`.

```bash
openbrowser-ai web-search "OpenBrowser MCP docs"
openbrowser-ai web-search "OpenBrowser MCP docs" --json --output web-search-results.json
openbrowser-ai web-search "OpenBrowser MCP docs" --urls-only --output web-search-urls.txt
openbrowser-ai scrape --urls-file web-search-urls.txt --no-browser --output scraped-pages.jsonl --output-format jsonl
```

`--format markdown` (the default) or `--format json` selects page content; `--output-format json|jsonl` selects batch serialization. `--urls` is an alias for `--url`.

Search snippets are discovery previews. Scrape and read the source page before citing it. The package caps `max_results` at 20.

`--no-browser` is OpenBrowser no-browser mode. It starts no Chrome, Blink, or V8 process, never falls back to a browser, and cannot run JavaScript, take screenshots, or use browser cookies. Use the default `auto` engine or `--engine browser` when a page needs JavaScript.

### 3.2. Fast CLI paths

A warm `openbrowser-ai -c` call uses a standard-library thin client against the daemon. A clean cold start uses the synchronous startup path to start the daemon and execute the code without importing the full async client in the normal case. The full client handles stale files, lock contention, Windows, and early startup failure. Native wheels use the native launcher for exact `-c CODE`. No extra setup is required.

For static pages, `openbrowser-ai scrape --no-browser` uses OpenBrowser no-browser mode. It uses a light console entry that does not import the browser or configuration stack, starts no Chrome, Blink, or V8 process, and never falls back to a browser. Multi-URL batches use bounded concurrency:

```bash
openbrowser-ai scrape https://example.com --no-browser --format text
openbrowser-ai scrape https://a.example https://b.example --no-browser --jsonl --concurrency 8
```

It cannot run JavaScript, take screenshots, or use browser cookies. Use the default `auto` engine or `--engine browser` when a page needs JavaScript.

## 4. Step 3 -- Inspect and repair config

```bash
openbrowser-ai config status
```

Read `path`, `state`, and `restart_required`. A missing file is created with defaults once. A legacy, invalid, or unreadable file is never rewritten. If the file is invalid, repair it in place or move it to a unique backup name and run `config status` again. Moving it aside does not migrate old settings.

Set a hosting provider key only when the user wants Agent or CodeAgent runs that use that hosted provider:

```bash
export GOOGLE_API_KEY=...   # or OPENAI_API_KEY / ANTHROPIC_API_KEY
```

Local models need no hosted provider key.

MCP and `openbrowser-ai -c` need no separate OpenAI, OpenBrowser, or MCP API key. Do not print the value.

**Best route.** Verify the routes in this order: MCP `web_search` and `scrape_web`, `openbrowser-ai scrape URL --engine http`, `openbrowser-ai warm` with `-c` for interactive CLI work, and `create_context` with `execute_code` for interactive MCP work. Confirm the modern MCP catalog exposes seven tools and uses the lean transport by default. Set `OPENBROWSER_MCP_TRANSPORT=sdk` for a client that requires the SDK transport. Both the CLI and MCP routes need no separate API key. Use `get_status` after a failed or stalled call, and `reset_browser` only when no usable page target remains.

## 5. Step 4 -- Configure MCP

The installed server command is `openbrowser-ai --mcp`. The zero-install form is `uvx openbrowser-ai --mcp`. The default stdio transport is a lean JSON-RPC loop that answers discovery and `tools/list` before it imports the MCP SDK. Set `OPENBROWSER_MCP_TRANSPORT=sdk` to use the MCP SDK 2.3 escape hatch. Invalid values exit with code 2. Modern `2026-07-28` clients see seven tools: `create_context`, `execute_code`, `get_status`, `reset_browser`, `close_context`, `web_search`, and `scrape_web`. The legacy handshakes `2024-11-05`, `2025-03-26`, `2025-06-18`, and `2025-11-25` see four tools: `execute_code`, `get_status`, `reset_browser`, and `web_search`. Both catalogs include stateless `web_search`. The modern catalog adds stateless `scrape_web`, which fetches one HTTP(S) page in OpenBrowser no-browser mode: it starts no Chrome, Blink, or V8 process and stays on the HTTP path. JavaScript, screenshots, and browser cookies are unavailable on this path. Neither stateless tool needs a `context_id`. `scrape_web` stays on the HTTP path; `web_search` may start one headless Bing fallback when keyless providers miss. Use the handle returned by `create_context` for stateful calls. `execute_code` accepts `reset_before=true` to recover a stuck browser and rerun on the same profile in one call. OpenBrowser `0.1.268` exposes `web_search` in the modern and legacy catalogs. Use `web_search` in new integrations.

Add it to the agent's native MCP configuration.

Claude Code project `.mcp.json`:

```json
{
  "mcpServers": {
    "openbrowser": {
      "command": "openbrowser-ai",
      "args": ["--mcp"]
    }
  }
}
```

Codex `~/.codex/config.toml`:

```toml
[mcp_servers.openbrowser]
command = "openbrowser-ai"
args = ["--mcp"]
```

Claude Desktop uses `claude_desktop_config.json` with the same `mcpServers` object.

OpenCode `opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "openbrowser": {
      "type": "local",
      "command": ["openbrowser-ai", "--mcp"],
      "enabled": true
    }
  }
}
```

If `openbrowser-ai` is not on the agent's PATH, replace it with the absolute path to the installed executable. To use uvx instead, set `command` to `uvx` and `args` to `["openbrowser-ai", "--mcp"]`; do not put the whole command in one string.

Useful MCP environment variables:

| Variable | Use | Default |
|---|---|---|
| `OPENBROWSER_MCP_TRANSPORT` | Stdio implementation: `lean` or `sdk`. Invalid values exit with code 2 | `lean` |
| `OPENBROWSER_HEADLESS` | Run without a visible window | `true` |
| `OPENBROWSER_ALLOWED_DOMAINS` | Comma-separated domain whitelist | none |
| `OPENBROWSER_BLOCK_PRIVATE_NETWORKS` | Block private, loopback, link-local, metadata, reserved, multicast, and unspecified navigation destinations before connection | `false` |
| `OPENBROWSER_BLOCK_PRIVATE_NETWORK_REQUESTS` | Intercept documents and subresources and block private network destinations before the network. Requires the navigation policy | `false` |
| `OPENBROWSER_RENDER_MODE` | Asset policy for new contexts: `full`, `lightweight`, or `no-render` | `full` |
| `OPENBROWSER_TEXT_ONLY` | Set to `1` to block external CSS, images, fonts, media, and text tracks while keeping scripts and screenshots | `false` |
| `OPENBROWSER_BLOCK_RESOURCES` | Comma-separated groups to block: `css`, `images`, `fonts`, `media`, `scripts` | none |
| `OPENBROWSER_USER_DATA_DIR` | Explicit shared profile; concurrent owners are rejected | per-context managed profile |
| `OPENBROWSER_STORAGE_STATE` | One-time MCP seed for cookies plus localStorage | per-context copy |
| `OPENBROWSER_MCP_MAX_CONTEXTS` | Open contexts total, including legacy | `16` |
| `OPENBROWSER_MCP_WORKSPACE_DIR` | Base directory for per-context workspaces | `~/Downloads/openbrowser-mcp/workspace` |
| `OPENBROWSER_MCP_START_TIMEOUT` | Browser startup bound in seconds | `30` |
| `OPENBROWSER_MCP_EXEC_TIMEOUT` | Tool call timeout in seconds | `110` |
| `OPENBROWSER_SHUTDOWN_TIMEOUT` | Cleanup bound in seconds | `20` |

## 6. Step 5 -- Install the skills

For skills.sh-compatible agents:

```bash
npx skills add billy-enrizky/openbrowser-ai
```

Install only this setup skill:

```bash
npx skills add billy-enrizky/openbrowser-ai --skill setup -a codex
```

These commands install skill files. They do not execute the setup workflow. Run this skill after installation to configure the CLI and MCP server.

Claude Code plugin:

```bash
claude plugin marketplace add billy-enrizky/openbrowser-ai
claude plugin install openbrowser@openbrowser-ai
```

Codex manual installation is documented at `https://github.com/billy-enrizky/openbrowser-ai/blob/main/.codex/INSTALL.md`. OpenCode manual installation is documented at `https://github.com/billy-enrizky/openbrowser-ai/blob/main/.opencode/INSTALL.md`.

## 7. Step 6 -- Understand the profiles

- CLI daemon profile: `~/.config/openbrowser/profiles/daemon`. This is a Chrome user-data directory. No `storage_state.json` is written unless configured.
- Modern MCP context profile: `~/.config/openbrowser/profiles/mcp-<owner-id>`, seeded once from `profiles/default/storage_state.json`.
- Legacy MCP owner profile: `mcp-<server-instance-id>`.
- MCP workspaces: `~/Downloads/openbrowser-mcp/workspace/<owner-id>`.
- MCP downloads: `~/Downloads/openbrowser-mcp/<owner-id>`.
- Daemon downloads: `~/Downloads/openbrowser-daemon`.
- Set `OPENBROWSER_USER_DATA_DIR` for a shared profile. The profile lease rejects concurrent owners.
- Set `OPENBROWSER_DAEMON_PROFILE_ISOLATION=true` or `OPENBROWSER_DAEMON_PROFILE_DIR` for isolated daemons.

## 8. Step 7 -- Verify a real browser

First verify the HTTP-only path. It should print page text without starting Chromium:

```bash
openbrowser-ai scrape https://example.com --engine http --format text
```

Then verify a real browser. Use the direct API so verification never attaches to or stops a daemon:

```bash
python3 - <<'PY'
import asyncio
from openbrowser import BrowserProfile, BrowserSession


async def main():
    session = BrowserSession(
        browser_profile=BrowserProfile(headless=True, user_data_dir=None)
    )
    try:
        await session.start()
        await session.navigate_to("https://example.com")
        print(await session.get_current_page_title())
        print(session.lifecycle_snapshot()["health"]["phase"])
    finally:
        await session.stop()


asyncio.run(main())
PY
```

`user_data_dir=None` creates a throwaway profile. The script starts a real Chrome, prints the title and health phase, and stops. It does not touch the user's daemon or profile. A document title does not prove application hydration.

If you also want to verify the CLI daemon, run `openbrowser-ai -c "..."` explicitly. On macOS/Linux, set `OPENBROWSER_SOCKET` and `OPENBROWSER_DAEMON_PROFILE_DIR` to isolate it. On Windows the daemon uses fixed port 19222 and ignores `OPENBROWSER_SOCKET`, so only stop a daemon you started.

For a batch of autonomous commands, start the daemon and browser once before the first call:

```bash
openbrowser-ai warm
```

This starts the daemon and browser and prints `{"ok": true, "elapsed_ms": ..., "url": ...}`. Later `openbrowser-ai -c` calls reuse the same process. The command does not change the browser profile or navigate to an external site.

Optional MCP smoke test:

This test exercises the default lean transport. To test the SDK transport, set `OPENBROWSER_MCP_TRANSPORT=sdk` in the child environment.

```python
import asyncio
from mcp import Client, StdioServerParameters

async def main():
    async with Client(StdioServerParameters(command="openbrowser-ai", args=["--mcp"])) as client:
        created = await client.call_tool("create_context", {})
        context_id = created.structured_content["context_id"]
        try:
            await client.call_tool("execute_code", {
                "context_id": context_id,
                "code": "print(await evaluate('document.title'))",
            })
        finally:
            await client.call_tool("close_context", {"context_id": context_id})

asyncio.run(main())
```

## 9. Step 8 -- Report

Print a short setup report:

- Installed version
- Config path and state
- Browser path or channel
- MCP command and config location
- Skills installed
- Profile and download paths
- Verification result
- Optional providers skipped
- Confirmation that the isolated verification daemon and profile were removed

Do not print secrets. Do not claim a page is ready beyond the document milestone that was observed.

## 10. Chrome extension workspace

OpenBrowser Agent Workspace 0.2.0 is the full-tab Chrome extension and optional side panel. It is a client of the local loopback OpenBrowser broker in this build, which owns execution. Installed Codex, Claude Code, OpenCode, and Cursor CLIs can run as streaming harnesses, and the broker owns one active run per thread, their process groups, model and effort mapping, stop, and receipts. Codex is fixture-run verified; Claude Code, OpenCode, and Cursor are marked experimental until authenticated end-to-end runs are verified. Local harness runs reject page and attachment provenance fields separately from the bounded mention context. The Imports view discovers local Codex, Claude Code, Antigravity, Cursor, and OpenCode configuration, MCP servers, skills, and settings, and imports session history from all five automatically by default. Antigravity chunk-only transcripts and Cursor ACP store databases are not imported. OpenCode sessions come from the local SQLite store; projection-only sessions can contain user prompts without assistant text.

Build and load it from a source checkout. This needs Bun and Rust 1.89 or newer:

```bash
rustup target add wasm32-unknown-unknown
cd rust
cargo build --locked --release --target wasm32-unknown-unknown -p openbrowser-wasm
cargo build --locked --release -p openbrowser-native-host -p openbrowser-broker
cd ../extension
bun install --frozen-lockfile
bun run build
cd ..
```

Open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select `extension/dist` (which bundles the compiled Rust WebAssembly policy core `assets/openbrowser_core.wasm`). Copy the 32-character extension ID shown on the card. Register the origin-pinned Chrome Native Messaging host (`com.openbrowser.broker`) once for automatic one-click connection across macOS, Linux, and Windows:

```bash
./rust/target/release/openbrowser-native-host --install-user --extension-id <chrome-extension-id>
```

Click the OpenBrowser action to connect automatically (the native host attaches to a running broker or starts one detached with your resolved `~/.zshrc` / Linux / Windows environment). You can also launch the broker manually and pair with a code:

```bash
./rust/target/release/openbrowser-broker --extension-id <chrome-extension-id> --print-pairing-code
```

The extension owns browser capability grants, tab and window control, page context, and the workspace. The broker owns terminal PTYs, worktrees, harness adapters, model routing, durable run state, and secrets. Provider tokens and API keys stay in the broker's memory or OS-backed secret store, never in `chrome.storage.local`. The extension lists and manages every tab in the current browser profile, including focus, metadata read, local workspace-label rename, navigate, pin, mute, reload, discard, duplicate, move, create, close, and confirmed bulk close, and supports `@tab:` mentions in the message box with origin and scope provenance. A shared in-scope mention also attaches a bounded snapshot of title, origin, and visible text; mentions never grant scope, and the broker redacts known secrets and does not save page text in run records. Page snapshots, screenshots, debugger attachment, and agent browser RPC require an explicit per-tab scope. Agent runs default to no automatic timeout, an explicit positive timeout clamps to 0.1 to 3600 seconds, and token usage is labeled as input, output, or total without estimated splits.

A new install opens the first-page setup first: Start, Install OpenBrowser on this computer (macOS and Linux copy one `curl -fsSL https://openbrowser.me/install.sh | bash` line with three numbered steps; Windows downloads and opens the installer with three numbered steps), Which agents do you want to use? (the broker runs Codex, Claude Code, Cursor or OpenCode's own installer), Sign in to your agents (the agent's own sign-in command, or a saved API key or company account kept in the broker secret store), Where should your agents work? (new project in `~/Projects` or a chosen folder), and One message, several agents. "Start my first chat" creates the first thread in the chosen project and opens the four-stop tour; Settings, General has "Show the tour again". "Finish later" leaves one card and one button, and New thread, Send or Choose a folder open the first unfinished step. The runtime address and pairing code are in Settings, section Connection.

See `extension/README.md`, `extension/privacy.html`, and `extension/permission-justifications.md` for full permissions, privacy, and build verification details.
