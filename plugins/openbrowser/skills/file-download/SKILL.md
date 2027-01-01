---
name: file-download
description: |
  Download files from websites, save PDFs, and read downloaded content.
  Routes through keyless local MCP `create_context` and `execute_code` tools plus the `openbrowser-ai -c` CLI. No separate API key is required.
  Trigger when the user asks to: download a file, save a PDF, export a document,
  fetch a file from a URL, grab a report, download and read a PDF, or save page content as a file.
allowed-tools:
  - Bash(openbrowser-ai:*)
  - Bash(curl:*)
  - Bash(uv:*)
  - Bash(irm:*)
  - Bash(sleep:*)
  - Read
  - Write
  - mcp__plugin_openbrowser_openbrowser__create_context
  - mcp__plugin_openbrowser_openbrowser__execute_code
  - mcp__plugin_openbrowser_openbrowser__get_status
  - mcp__plugin_openbrowser_openbrowser__reset_browser
  - mcp__plugin_openbrowser_openbrowser__close_context
  - mcp__plugin_openbrowser_openbrowser__web_search
  - mcp__plugin_openbrowser_openbrowser__scrape_web
---

# File Download

<!-- toc:start -->
## Contents

- [1. Setup](#1-setup)
- [2. Workflow](#2-workflow)
  - [2.1. Step 1 -- Navigate and find download links](#21-step-1----navigate-and-find-download-links)
  - [2.2. Step 2 -- Download a file by URL](#22-step-2----download-a-file-by-url)
  - [2.3. Step 3 -- Extract a download URL from the page](#23-step-3----extract-a-download-url-from-the-page)
  - [2.4. Step 4 -- Read a downloaded PDF](#24-step-4----read-a-downloaded-pdf)
  - [2.5. Step 5 -- Read other file types](#25-step-5----read-other-file-types)
  - [2.6. Step 6 -- Download multiple files](#26-step-6----download-multiple-files)
  - [2.7. Step 7 -- List all downloads](#27-step-7----list-all-downloads)
  - [2.8. Step 8 -- Wait for a click-triggered download](#28-step-8----wait-for-a-click-triggered-download)
  - [2.9. Step 9 -- Download from authenticated pages](#29-step-9----download-from-authenticated-pages)
- [3. Tips](#3-tips)
- [4. Cleanup](#4-cleanup)

<!-- toc:end -->

Download files from websites using the browser's authenticated session. Handles PDFs, CSVs, images, and any downloadable content. Preserves cookies and login sessions for authenticated downloads.

Authenticated downloads need the browser session. OpenBrowser no-browser mode starts no Chrome, Blink, or V8 process. It does not send browser cookies and cannot run JavaScript. Use `download_file()` for files that depend on a login.

The CLI examples below run with `openbrowser-ai -c`. The MCP route runs the same browser functions inside `execute_code`; place a complete task sequence in one `execute_code` call and reuse its `context_id` for later calls. The CLI daemon starts automatically and persists variables across calls. Run `openbrowser-ai warm` once before a multi-call CLI workflow to start the daemon and browser before the workflow begins. Most browser functions are async, use `await`. `list_downloads()`, `download_outcomes()`, and `download_failures()` are synchronous.

`openbrowser-ai -c` needs no separate OpenAI, OpenBrowser, or MCP API key.

The CLI daemon persists cookies and login state in the Chrome user-data directory at `~/.config/openbrowser/profiles/daemon`, so authenticated sessions can be reused across later runs. No `storage_state.json` file is written unless you configure one explicitly.

**Best route.** Call `download_file` for URL downloads and cookie-bound files. For a click-triggered download, create the `wait_for_download` task before the click in the same `execute_code` call, then await it. Use `download_outcomes()` and `download_failures()` for synchronous history, and `list_downloads()` for the directory listing. Keep one MCP context or CLI daemon through login and download so the browser session and cookies stay attached. For MCP, call `create_context` once, pass its `context_id` to every `execute_code` call, and call `close_context` when the task ends. Use `openbrowser-ai -c` for a one-off CLI download or when MCP is unavailable, and run `openbrowser-ai warm` once before repeated CLI calls. Both routes need no separate API key. Use `get_status` after a failed or stalled call, and `reset_browser` only when no usable page target remains.

## 1. Setup

Before running, verify openbrowser-ai is installed:

```bash
openbrowser-ai --help
```

If not found, install:

```bash
# macOS/Linux: download, inspect, then run
curl -fsSL https://raw.githubusercontent.com/billy-enrizky/openbrowser-ai/main/install.sh -o /tmp/openbrowser-install.sh
less /tmp/openbrowser-install.sh
sh /tmp/openbrowser-install.sh
```

```powershell
# Windows PowerShell: download, inspect, then run
Invoke-WebRequest https://raw.githubusercontent.com/billy-enrizky/openbrowser-ai/main/install.ps1 -OutFile "$env:TEMP\openbrowser-install.ps1"
Get-Content "$env:TEMP\openbrowser-install.ps1"
& "$env:TEMP\openbrowser-install.ps1"
```

For a pinned release with its SHA-256 digest, and for the one-line convenience form, see `plugin/skills/setup/SKILL.md`.

## 2. Workflow

### 2.1. Step 1 -- Navigate and find download links

```bash
openbrowser-ai -c - <<'EOF'
await navigate("https://example.com/reports")

# Get browser state to find clickable download links
state = await browser.get_browser_state_summary(include_screenshot=False)
for idx, el in state.dom_state.selector_map.items():
    text = el.get_all_children_text(max_depth=1)
    if "download" in text.lower() or "pdf" in text.lower() or "export" in text.lower():
        print(f"[{idx}] {el.tag_name}: {text}")
EOF
```

### 2.2. Step 2 -- Download a file by URL

Use `download_file()` to download directly. This uses the browser's JavaScript `fetch` internally, preserving cookies and authentication:

```bash
openbrowser-ai -c - <<'EOF'
path = await download_file("https://example.com/reports/annual-report.pdf")
print(f"Saved to: {path}")
EOF
```

With a custom filename:

```bash
openbrowser-ai -c - <<'EOF'
path = await download_file(
    "https://example.com/api/export?format=csv",
    filename="sales-data.csv"
)
print(f"Saved to: {path}")
EOF
```

### 2.3. Step 3 -- Extract a download URL from the page

When the download URL is not directly visible, extract it from a link or button:

```bash
openbrowser-ai -c - <<'EOF'
# Extract href from a download link
download_url = await evaluate("""
(function(){
  const link = document.querySelector("a[href$=\".pdf\"]");
  return link ? link.href : null;
})()
""")

if download_url:
    path = await download_file(download_url)
    print(f"Downloaded: {path}")
else:
    print("No PDF link found")
EOF
```

### 2.4. Step 4 -- Read a downloaded PDF

After downloading, use `pypdf` to extract text (requires `pip install openbrowser-ai[pdf]`):

```bash
openbrowser-ai -c - <<'EOF'
from pypdf import PdfReader

reader = PdfReader(path)
print(f"Pages: {len(reader.pages)}")

# Extract text from all pages
for i, page in enumerate(reader.pages):
    text = page.extract_text()
    print(f"--- Page {i+1} ---")
    print(text[:500])
EOF
```

### 2.5. Step 5 -- Read other file types

```bash
openbrowser-ai -c - <<'EOF'
from pathlib import Path

file_path = Path(path)

# CSV
if file_path.suffix == ".csv":
    import pandas as pd
    df = pd.read_csv(file_path)
    print(df.to_string())

# JSON
if file_path.suffix == ".json":
    import json
    data = json.loads(file_path.read_text())
    print(json.dumps(data, indent=2))

# Plain text
if file_path.suffix in (".txt", ".md", ".log"):
    print(file_path.read_text())
EOF
```

### 2.6. Step 6 -- Download multiple files

```bash
openbrowser-ai -c - <<'EOF'
urls = [
    "https://example.com/report-q1.pdf",
    "https://example.com/report-q2.pdf",
    "https://example.com/report-q3.pdf",
]

paths = []
for url in urls:
    path = await download_file(url)
    paths.append(path)
    print(f"Downloaded: {path}")

print(f"Total files: {len(paths)}")
EOF
```

### 2.7. Step 7 -- List all downloads

```bash
openbrowser-ai -c - <<'EOF'
files = list_downloads()
for f in files:
    print(f)
print(f"Total: {len(files)} files")
EOF
```

### 2.8. Step 8 -- Wait for a click-triggered download

When a button or link triggers the download, start `wait_for_download` before the click. The waiter captures the terminal outcome even when the file finishes quickly.

```bash
openbrowser-ai -c - <<'EOF'
import asyncio

waiter = asyncio.create_task(wait_for_download(timeout=30))
await click(download_button_index)
outcome = await waiter

print(outcome["phase"], outcome["path"], outcome["file_size"], outcome["stage"])
if outcome["phase"] == "failed":
    print(outcome["error"])
EOF
```

`wait_for_download` returns `phase` (`completed`, `failed`, or `cancelled`), `path`, `file_size`, `file_type`, `stage`, `error`, and `download_ref`. To inspect earlier attempts, call `download_outcomes()`. To list only failures, call `download_failures()`. A `download_ref` resolves only in the current browser session's live registry; after the session stops or is replaced, read the completed history instead.

### 2.9. Step 9 -- Download from authenticated pages

`download_file()` preserves the browser's login session on its browser-fetch path. Log in first, then download:

```bash
openbrowser-ai -c - <<'EOF'
# Navigate and log in
await navigate("https://portal.example.com/login")
await input_text(username_index, "user@example.com")
await input_text(password_index, "password")
await click(login_button_index)
await wait(2)

# Now download an authenticated resource
path = await download_file("https://portal.example.com/api/reports/confidential.pdf")
print(f"Downloaded: {path}")
EOF
```

## 3. Tips

- Code is piped via stdin using heredoc (`-c - <<'EOF'`), so all Python syntax works without shell escaping issues.
- Prefer `download_file(url)` when you need a deterministic filename and return path. `navigate()` may auto-download a PDF when `auto_download_pdfs` is enabled. It does not return the saved path.
- The browser-fetch path preserves cookies and authentication. The `requests` fallback does not send browser cookies, so authenticated downloads can fail after fallback.
- Start `wait_for_download` before a click that triggers a download. A fast download can finish before a wait started afterward.
- Filename conflicts are handled automatically with `(N)` suffix (e.g., `report (1).pdf`).
- If no filename is provided, it is derived from the URL path.
- Use `list_downloads()` to see all files saved in the downloads directory. `download_outcomes()` and `download_failures()` are synchronous.
- For large files, `download_file()` has a 120-second timeout.

## 4. Cleanup

Run this step after the task, whether it succeeded or failed.

**MCP route cleanup.** Call `close_context` with the same `context_id` after the last `execute_code` call. When the result is `close_failed` with `retryable: true`, call `close_context` again. Keep the close result in the task record.

**Do not stop a daemon you did not start.** Check `openbrowser-ai daemon status` before the first browser call. If it already reports a running daemon, reuse it and leave it running at the end. If it reports `daemon_not_running`, this run starts one and must clean it up.

For a daemon started by this run:

```bash
openbrowser-ai daemon stop
```

`daemon stop` only acknowledges the request and returns. Poll `openbrowser-ai daemon status` until it reports `daemon_not_running`, up to about 30 seconds. If the daemon does not exit, run `openbrowser-ai daemon force-stop`, which waits and verifies listener, owner, and browser cleanup.

If the task can fail mid-workflow, run the workflow and cleanup in one shell block. The same shell detects daemon ownership before installing the EXIT trap:

```bash
status=$(openbrowser-ai daemon status 2>&1 || true)
case "$status" in
  *daemon_not_running*) OPENBROWSER_DAEMON_OWNED=1 ;;
  *) OPENBROWSER_DAEMON_OWNED=0 ;;
esac

cleanup() {
  if [ "${OPENBROWSER_DAEMON_OWNED:-0}" != "1" ]; then
    return 0
  fi
  openbrowser-ai daemon stop >/dev/null 2>&1 || true
  i=0
  while [ "$i" -lt 30 ]; do
    status=$(openbrowser-ai daemon status 2>&1 || true)
    case "$status" in
      *daemon_not_running*) return 0 ;;
    esac
    sleep 1
    i=$((i + 1))
  done
  openbrowser-ai daemon force-stop >/dev/null 2>&1 || true
}
trap cleanup EXIT
# Place every openbrowser-ai -c call for this run in this same shell block.
```

Persist results to disk before stopping the daemon. `daemon reset` clears the Python namespace. Call `done()` only to mark the task complete inside the agent loop. Persist results and stop the daemon for cleanup.

Downloaded files in `~/Downloads/openbrowser-daemon/` survive `daemon stop` and `daemon reset`. Persist the exact paths you need before cleanup.
