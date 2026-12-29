# OpenBrowser

AI-powered browser automation for Codex. OpenBrowser gives Codex direct control of real web browsers: navigate sites, click, type, extract structured data, fill forms, run accessibility audits, download files, and automate multi-step workflows with Python.

## Requirements

- Google Chrome or Chromium
- [uv](https://docs.astral.sh/uv/) on `PATH`; the bundled MCP server starts with `uvx`

Local MCP and CLI sessions need no separate OpenAI, OpenBrowser, or MCP API key.

## What this plugin includes

- **MCP server `openbrowser`** (stdio, `uvx openbrowser-ai --mcp`)
- **Eight skills**: `setup`, `deep-research`, `web-scraping`, `form-filling`, `e2e-testing`, `page-analysis`, `accessibility-audit`, `file-download`

## MCP tools

| Tool | Purpose |
|------|---------|
| `create_context` | Start an isolated browser context and return its `context_id` |
| `execute_code` | Run async Python with browser functions in a persistent per-context namespace |
| `get_status` | Read-only lifecycle, tab, and browser health snapshot |
| `reset_browser` | Close a stuck browser while keeping scalar namespace variables |
| `close_context` | Release the context and its managed browser profile |
| `web_search` | Stateless web search; snippets are discovery previews |
| `scrape_web` | Stateless HTTP(S) page fetch in no-browser mode |

Stateful calls start with `create_context`, pass the returned `context_id` to `execute_code`, `get_status`, and `reset_browser`, then call `close_context` when finished. `web_search` and `scrape_web` start no browser. Older MCP handshakes see four tools: `execute_code`, `get_status`, `reset_browser`, and `web_search`.

## Skills

| Skill | Use for |
|-------|---------|
| `setup` | Install the CLI and Chromium, configure MCP and profiles, verify a real browser session |
| `deep-research` | Cited multi-source web research with markdown and JSON reports |
| `web-scraping` | Structured extraction, pagination, and multi-page scraping |
| `form-filling` | Forms, login and registration flows, multi-step wizards |
| `e2e-testing` | Test web apps end to end by simulating user interactions |
| `page-analysis` | Page content, structure, metadata, and interactive elements |
| `accessibility-audit` | WCAG compliance, headings, labels, alt text, ARIA, landmarks |
| `file-download` | Download PDFs, CSVs, and images with the browser session, then read them |

## CLI

The same engine is available from the terminal:

```bash
openbrowser-ai warm
openbrowser-ai -c "await navigate('https://example.com')"
openbrowser-ai -c "print(await evaluate('document.title'))"
```

## Links

- [Documentation](https://docs.openbrowser.me)
- [CLI and MCP guide](https://docs.openbrowser.me/customize/integrations/native-cli)
- [Source repository](https://github.com/billy-enrizky/openbrowser-ai)
- [Security policy](https://github.com/billy-enrizky/openbrowser-ai/blob/main/SECURITY.md)
- [Privacy policy](https://openbrowser.me/privacy)
- [Terms of service](https://openbrowser.me/terms)

## License

MIT
