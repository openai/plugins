# LageSkills Deploy

Codex plugin for deploying a local web project to a public HTTPS URL on the
Lage Cloud (拉格云) platform, and for recovering from failed deployments.

## What it does

The bundled `code-agent-deploy` skill gives Codex a complete deploy loop:

1. **Inspect** — detects the stack (Next.js, Vite/React, static HTML, Node.js/Express, Python, Go, Docker) and the files the platform needs.
2. **Choose a target** — static site, prebuilt Node app, or container, whichever fits the app.
3. **Deploy** — runs `appcli deploy` (or writes a `deploy.manifest.json` when the project needs explicit build/runtime settings) and returns a public HTTPS URL.
4. **Verify** — checks the live URL and the health endpoint instead of trusting the CLI exit code.
5. **Fix** — reads build and runtime logs and maps common failures (no start command, listening on the wrong port, native module mismatch, database not mounted, build timeout) to concrete changes, then re-deploys.

It also covers day-two operations: list deployments, read logs, roll back, bind a custom domain, set environment variables, and delete a deployment.

## Requirements

- Node.js ≥ 22 on the machine running Codex.
- The `appcli` CLI, either downloaded from `https://console.lageyun.com/downloads/appcli` or installed with `npm i -g @lagecloud/appcli`.
- A Lage Cloud account and a deploy key already configured locally (`appcli login` / personal configuration). The skill never asks Codex to read credentials directly; it calls the CLI, which owns the secret.

There is a free tier; paid tiers raise limits (concurrent deployments, custom domains, resources).

## Install

```bash
mkdir -p ~/.codex/plugins
git clone https://github.com/lageai/code-agent-deploy.git ~/.codex/plugins/lageyun
```

Then point Codex at that plugin directory, or install it from this marketplace
entry once it is published here.

## Scope and dependencies

This plugin is vendor-specific by design: it deploys to the Lage Cloud platform
and requires its CLI and an account. It is not a general-purpose deploy agent,
and it does not attempt to support other hosting providers.

Source repository: <https://github.com/lageai/code-agent-deploy>
Skill page (Chinese): <https://skillhub.cn/skills/org-5k9f212o/code-agent-deploy>
