---
name: csr-view-saved-run
description: Open a downloaded or local completed Daybreak Red Team assessment in its authenticated read-only dashboard and manage the viewer process.
---

# View a saved assessment

For a complete existing local run directory, call `red_open_saved_run` with
its absolute `run_path`. The local tools work without a staging account.
For an owned Red assessment with a retained result, use `red_open_result` when
that tool is available. It opens a preparation view immediately, authenticates, and reuses the private
result cache or downloads, verifies, and extracts the result. Use
`red_viewer_summary` with the returned viewer ID once preparation completes. Do not start an assessment to obtain a preview.

The tool result opens the bundled read-only MCP App. Do not open a browser tab
for saved results. The app reads bounded projections through MCP; its local
viewer credentials stay in the MCP process. Keep `viewerId` for cleanup.
Report success only after the app renders. If the host cannot render MCP Apps,
explain that limitation rather than claiming it opened.

Keep the viewer running while the operator reads it. Use `red_close_viewer` when
finished. Cached gzip archives and extracted files are shared across restarts and retained
even with `remove_extracted_copy: true`; caller-supplied runs are never deleted. MCP shutdown stops its viewers and retains files.

A diagnostic-only archive cannot populate a native dashboard. Report
`no_native_run` clearly and retain its downloaded path for inspection. If the
viewer rejects the run, preserve the archive; do not disable evidence checks,
repair the original, or rerun the assessment. Red downloads gzip archives using the stored and uncompressed sizes and digests
declared by the authenticated API. Extraction uses bounded memory without a
retained decompressed TAR. Other formats require a separately verified complete
local run directory.

Display the dashboard as soon as the open tool returns `viewerId`. The loading
screen stays visible while the plugin downloads and verifies the viewer for
this platform. Subsequent opens reuse the verified executable. For offline first use, configure a trusted
absolute `LIDA_VIEWER_PATH` before starting MCP.
Do not install a full Linux assessment runtime on macOS or Windows to view saved results. On Windows, use a local fixed drive
and an account-owned directory whose ACL grants access only to that account,
SYSTEM, and local administrators. Do not bypass an ACL or PowerShell policy rejection.
