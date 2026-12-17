---
name: csr-view-saved-run
description: Review a completed Fleet campaign in Daybreak Red Team or open a saved native assessment in its read-only dashboard and manage the viewer process.
---

# View a saved assessment

For a complete existing local run directory, call `red_open_saved_run` with
its absolute `run_path`. The saved run stays local. Nightly requires sign-in to download an uncached viewer.
For a hosted assessment ID, check `red_assessment_status` first. If
`assessment.compute` is `hosted_fleet` (or `hosted_swarm` on older versions), follow the
[Fleet campaign view instructions](references/csr-hosted-assessment.md#choose-the-campaign-view-for-this-execution).
Fleet results live in Daybreak Red Team. Skip native viewers and archive downloads.
For Fleet discovery or finding review, follow
[Find Fleet campaigns and read findings](references/csr-hosted-assessment.md#find-fleet-campaigns-and-read-findings).
Never use those three Fleet tools for native or local saved runs.

For an owned native Red assessment with a retained result, use `red_open_result` when
that tool is available. It authenticates, opens a preparation view and reuses
the private result cache or downloads, verifies, and extracts the result. Use
`red_viewer_summary` with the returned viewer ID once preparation completes. Do not start an assessment to obtain a preview.

The tool result opens the bundled read-only MCP App. Do not open a browser tab
for saved native results. The app reads bounded projections through MCP; its local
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
