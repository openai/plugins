# boxfor.ai Plugin for Codex & ChatGPT

Official [boxfor.ai](https://boxfor.ai) plugin bundling the remote OAuth 2.1 Streamable HTTP MCP server (`https://boxfor.ai/mcp`) and the `boxfor-deploy` full-stack deployment skill.

## Included Surfaces

- **Remote MCP Server (`.mcp.json`):** Connects `https://boxfor.ai/mcp` (OAuth 2.1 + PKCE Dynamic Client Registration, granular `readOnlyHint` / `destructiveHint` tool annotations) to provision Ubuntu 24.04 KVM virtual machines, run commands, manage systemd background services, snapshot/rollback disks, and publish public HTTPS/WSS routes.
- **Deployment Skill (`skills/boxfor-deploy`):** Workflow guidance for deploying stateful Python (`FastAPI`, `Flask`), Node.js 22 (`Express`, `WebSockets`, `node:sqlite`), SQLite (`/data`), and Docker web applications that stay online with no 15-minute idle spin-down.

## Links

- Website: https://boxfor.ai
- Documentation: https://boxfor.ai/docs/guides
- Privacy Policy: https://boxfor.ai/privacy
- Terms of Service: https://boxfor.ai/terms
- Source & SDKs: https://github.com/boxforai/boxfor
