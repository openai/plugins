# Daybreak saved results

This draft serves one bundled MCP App and two app-only tools. It leaves the chat server and its tool list intact. The marketplace manifest does not enable the viewer. The default entry point has no consent provider and denies every history read.

The scanner helper must evaluate current profile, workspace policy and repository consent for each scan before resolving links or aggregating findings. The widget can narrow this result by ID. It cannot authorize a scan. The viewer has no database, repository, model or connection setup of its own.

## Test a staged package

Run `node --test tests/saved-viewer.test.mjs` from the plugin directory. To assemble a separate test package, use a build with the scanner's `readSavedHistory` helper, the reviewed self-contained Daybreak workbench HTML, and the expected SHA-256 from its build.

```sh
node mcp/viewer/stage.mjs "$WORKBENCH_HTML" "$WORKBENCH_SHA256"
```

The script prints a new temporary plugin directory. It checks the helper export and asset digest before adding the resource and viewer registration to that copy. The digest checks integrity only. It does not establish that the UI has been approved for distribution.

Before enabling the viewer, use a released scanner build, connect a trusted in-process policy provider, and verify the reviewed UI from a clean installation. Exercise denial and revocation, scoped counts and details, empty scans, and reopening the app on macOS and Windows.
