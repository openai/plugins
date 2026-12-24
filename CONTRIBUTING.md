# Contributing

Thanks for helping improve the Codex plugins in this repository. Keep each pull request focused on one plugin or one related fix so it is easier to review.

## Get started

1. Check the plugin's `README.md`, `AGENTS.md`, and test instructions before editing. Some plugins have their own build or validation steps.
2. Fork this repository on GitHub, then clone your fork and add the upstream repository:

   ```bash
   git clone https://github.com/<your-github-name>/plugins.git
   cd plugins
   git remote add upstream https://github.com/openai/plugins.git
   git fetch upstream
   ```

3. Create a branch from the current `main` branch:

   ```bash
   git switch -c <short-change-name> upstream/main
   ```

## Make a change

Plugin packages live under `plugins/<plugin-name>/`. Each package must include a `.codex-plugin/plugin.json` manifest. A plugin may also include skills, an MCP server, an app surface, assets, scripts, or other supporting files.

For a new plugin, add a marketplace entry in `.agents/plugins/marketplace.json` when it should appear in the standard catalog. API-key login users have a separate catalog in `.agents/plugins/api_marketplace.json`. Add an entry there when the plugin should also appear in that catalog. Follow the source and policy patterns used by nearby entries.

Keep the change small and update the plugin's documentation when its setup, behavior, or interface changes. Avoid committing generated `.plugin-eval/` data or `node_modules/`.

## Validate the change

Run the checks documented by the plugin you changed. For a new or modified plugin, verify its manifest and relevant skills or integration files. In your pull request, list the commands you ran and any checks you could not run.

## Open a pull request

Push your branch to your fork and open a pull request against `openai/plugins` on `main`. Explain the user-facing change, summarize the implementation, and include validation results. Link a related issue when one exists.

The repository's `main` branch requires review before merge and uses squash merges. A pull request is ready to merge after required reviews and checks are complete.
