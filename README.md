[中文](README_CN.md)

# email-mcp

Model Context Protocol (MCP) server that can both send email via SMTP and retrieve email content via IMAP. The server is written in TypeScript, uses [nodemailer](https://nodemailer.com/) for SMTP delivery, [ImapFlow](https://imapflow.com/) for IMAP access, and surfaces two tools to MCP-compatible clients:

- `send_email` – validate input with Zod and send a message through your SMTP provider.
- `get_email` – fetch a specific message by UID, parse it with `mailparser`, and mark it as read by default.

The server is designed to run locally and connect to whichever MCP client you prefer (Cursor, Claude Code, Codex, etc.).

## Prerequisites

- Node.js 20 or newer (tested with Node 22.11.0).
- npm (bundled with Node) or another package manager that supports `package.json` scripts.
- Access credentials for both SMTP and IMAP accounts.

## Getting Started

```bash
# Install dependencies
git clone https://github.com/hcolde/email-mcp.git
cd email-mcp
npm install

# Compile TypeScript to JavaScript
npx tsc
```

After compilation, you can configure your MCP client. The server communicates via STDIO and is managed by the MCP client (started and stopped automatically).

## Configuration

Set the following environment variables before launching the server (e.g., by creating a local `.env` file – `dotenv/config` is loaded automatically):

| Purpose | Variable | Notes |
| --- | --- | --- |
| SMTP host | `SMTP_HOST` | e.g. `smtp.gmail.com` |
| SMTP port | `SMTP_PORT` | default `587`; secure mode automatically enabled when `465` |
| SMTP username | `SMTP_USER` | also used as default `from` address |
| SMTP password | `SMTP_PASS` | app password or OAuth token, depending on provider |
| IMAP host | `IMAP_HOST` | e.g. `imap.gmail.com` |
| IMAP port | `IMAP_PORT` | default `993` |
| IMAP secure flag | `IMAP_SECURE` | optional, defaults to `true` for port 993 |
| IMAP username | `IMAP_USER` | must match your mailbox login |
| IMAP password | `IMAP_PASS` | app password or OAuth token |

Example `.env`:

```dotenv
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=bot@example.com
SMTP_PASS=super-secret
IMAP_HOST=imap.example.com
IMAP_PORT=993
IMAP_USER=bot@example.com
IMAP_PASS=super-secret
IMAP_SECURE=true
```

## MCP Tools

| Tool | Input schema | Output highlights |
| --- | --- | --- |
| `send_email` | `{ to: string; subject: string; text?: string; html?: string; }` | `stdout` success message, `structuredContent` with message ID, accepted recipients, rejected recipients, transporter response |
| `get_email` | `{ mailbox?: string; uid: number; markSeen?: boolean (default true) }` | Parsed headers (from/cc/bcc), ISO timestamp, text + HTML bodies, attachment summaries, current flags |

## Integration with MCP Clients

Below are quick-start snippets for three popular MCP clients. These examples assume you've compiled the server with `npx tsc` and have the `dist/index.js` file ready.

### Claude Code

Claude stores MCP configuration in JSON. The simplest approach is the CLI helper:

```bash
claude mcp add email-mcp --scope local \
  -e SMTP_HOST=smtp.example.com \
  -e SMTP_PORT=587 \
  -e SMTP_USER=bot@example.com \
  -e SMTP_PASS=super-secret \
  -e IMAP_HOST=imap.example.com \
  -e IMAP_PORT=993 \
  -e IMAP_USER=bot@example.com \
  -e IMAP_PASS=super-secret \
  -- node /absolute/path/to/email-mcp/dist/index.js
```

### Codex

Codex CLI reads MCP configuration from `~/.codex/config.toml`. Add a section for the email server:

```toml
[mcp_servers.email-mcp]
command = "node"
args = ["/absolute/path/to/email-mcp/dist/index.js"]
startup_timeout_ms = 20000
env = { SMTP_HOST = "smtp.example.com", SMTP_PORT = "587", SMTP_USER = "bot@example.com", SMTP_PASS = "super-secret", IMAP_HOST = "imap.example.com", IMAP_PORT = "993", IMAP_USER = "bot@example.com", IMAP_PASS = "super-secret", IMAP_SECURE = "true" }

[sandbox_workspace_write]
network_access = true
```

Make sure the table lives under the top-level `mcp_servers` key (note the underscore). After saving the file, launch Codex and run `codex mcp list` to confirm the tools are registered. If Codex reports a startup timeout, increase `startup_timeout_ms` or run the Node script manually to check for configuration errors.

## License

MIT © 2025
