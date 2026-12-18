# OpenScrape plugin

Stateless, HTTP-first web scraping for AI agents: clean Markdown/text,
structured extraction, crawling, sitemaps, metadata, links, outlines,
forms, media, robots.txt, URL inspection, YouTube Trending, and
screenshots — via MCP, with a local Playwright fallback only when a page
needs JavaScript. No API keys, nothing stored, SSRF protections on by
default.

## MCP server

This plugin connects Codex to the hosted OpenScrape MCP server over
Streamable HTTP (`https://mcp.openscrape.dev/mcp`, see `.mcp.json`), and
ships the `openscrape` skill (`skills/openscrape/`) covering setup,
tool choice, and troubleshooting.

Prefer running it yourself? OpenScrape is open source (MIT): clone
<https://github.com/vardhan23v/openscrape>, run `pnpm install && pnpm build`,
register `apps/mcp-server/dist/index.js` over stdio with your agent, and
run `pnpm playwright:install` once for the browser fallback. Docker and
Cloudflare Tunnel deployment guides live in that repo's
`docs/remote-access.md`.

## Tools

`scrape_url`, `batch_scrape`, `crawl_website`, `extract_structured`,
`get_sitemap`, `extract_metadata`, `get_page_links`,
`extract_page_outline`, `get_robots_txt`, `inspect_url`,
`extract_forms`, `extract_media`, `youtube_trending`,
`capture_screenshot`.

Try: “Scrape https://example.com and summarise it”, “Map
https://example.com and list its URLs”, “What YouTube videos are
trending in the US?”.
