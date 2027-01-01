# FlagOS Skills (Codex plugin)

Vendored from [flagos-ai/skills](https://github.com/flagos-ai/skills) at commit `2ffcb67203d502c864f4e5191e75f936f4dabaa1` (Apache-2.0).

## Bundled skills

- `kernelgen-flagos` plus its 10 sibling `kernelgen-*.md` workflow guides. The sibling guides and body workflow are verbatim from upstream; `SKILL.md` frontmatter was normalized to Codex skill conventions (removing `argument-hint` and `compatibility` and adding an explicit `Use when` trigger phrase, with runtime prerequisites and upstream commit link recorded in the body).

## KernelGen MCP prerequisite

All operator code generation, optimization, and platform specialization in `kernelgen-flagos` is performed by the remote **KernelGen MCP** service — not by hand-writing kernels locally.

- Register and obtain a user Token at <https://kernelgen.flagos.io/mcp>.
- Default MCP endpoint (SSE): `https://kernelgen.flagos.io/sse/` with header `Authorization: Bearer <YOUR_KERNELGEN_TOKEN>`.
- Upstream `kernelgen-mcp-setup.md` writes the server under key `kernelgen-server` in `.mcp.json` (and notes upstream tool references such as `mcp__kernelgen-mcp__generate_kernel`; use the tool names exposed by your configured MCP server key in Codex).

## Other FlagOS skills

The full collection of 12 FlagOS skills (model migration, environment verification, performance testing, FlagRelease pipeline, vLLM plugin setup, and more) lives at <https://github.com/flagos-ai/skills> and on ClawHub under `@flagos` (<https://clawhub.ai/flagos/skills>).
