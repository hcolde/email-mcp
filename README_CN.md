[English](README.md)

# email-mcp

`email-mcp` 是一个实现 Model Context Protocol (MCP) 的本地服务器，能够通过 SMTP 发送邮件，并利用 IMAP 获取指定 UID 的邮件内容。项目使用 TypeScript 编写，核心依赖包括 [nodemailer](https://nodemailer.com/)（发送邮件）、[ImapFlow](https://imapflow.com/)（收取邮件）以及 [mailparser](https://nodemailer.com/extras/mailparser/)（解析邮件正文）。服务器目前暴露以下两个工具供 MCP 客户端调用：

- `send_email`：基于 Zod 输入模式校验后，通过配置的 SMTP 服务发送邮件。
- `get_email`：从指定邮箱（默认 `INBOX`）按 UID 抓取邮件，解析正文及元数据，并默认将该邮件标记为已读。

## 运行前提

- Node.js 20 及以上版本（开发测试环境：Node 22.11.0）。
- npm 或兼容的包管理工具。
- 可用的 SMTP/IMAP 凭据（用户名、密码或应用专用密码）。

## 快速上手

```bash
# 克隆项目并安装依赖
git clone https://github.com/hcolde/email-mcp.git
cd email-mcp
npm install

# 编译 TypeScript -> JavaScript
npx tsc
```

编译完成后即可配置 MCP 客户端。服务器通过 STDIO 与 MCP 客户端通信，由客户端负责启动和管理服务器进程。

## 环境变量配置

推荐创建 `.env` 文件（项目已加载 `dotenv/config`）：

| 作用 | 变量名 | 说明 |
| --- | --- | --- |
| SMTP 主机 | `SMTP_HOST` | 例如 `smtp.gmail.com` |
| SMTP 端口 | `SMTP_PORT` | 默认 `587`；如果是 `465` 将自动使用 SSL |
| SMTP 用户名 | `SMTP_USER` | 同时作为默认发件人 |
| SMTP 密码 | `SMTP_PASS` | 可使用应用专用密码或 OAuth 令牌 |
| IMAP 主机 | `IMAP_HOST` | 例如 `imap.gmail.com` |
| IMAP 端口 | `IMAP_PORT` | 默认 `993` |
| IMAP 是否安全 | `IMAP_SECURE` | 可选，默认对 `993` 为 `true` |
| IMAP 用户名 | `IMAP_USER` | 登录邮箱 |
| IMAP 密码 | `IMAP_PASS` | 应用专用密码或 OAuth 令牌 |

`.env` 示例：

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

## MCP 工具接口

| 工具 | 输入参数 | 输出要点 |
| --- | --- | --- |
| `send_email` | `{ to: string; subject: string; text?: string; html?: string; }` | `stdout` 返回发送结果，`structuredContent` 包含 messageId、accepted/rejected、transporter response |
| `get_email` | `{ mailbox?: string; uid: number; markSeen?: boolean (默认 true) }` | 返回解析后的发件人/收件人、ISO 时间戳、文本与 HTML 正文、附件概览、当前标志位 |

## 接入常见 MCP 客户端

以下示例假设你已通过 `npx tsc` 编译出 `dist/index.js`，并以 `/absolute/path/to/email-mcp` 作为项目绝对路径。

### Claude Code

可使用 CLI 工具快速注册：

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

Codex CLI 读取 `~/.codex/config.toml`。新增配置片段：

```toml
[mcp_servers.email-mcp]
command = "node"
args = ["/absolute/path/to/email-mcp/dist/index.js"]
startup_timeout_ms = 20000
env = { SMTP_HOST = "smtp.example.com", SMTP_PORT = "587", SMTP_USER = "bot@example.com", SMTP_PASS = "super-secret", IMAP_HOST = "imap.example.com", IMAP_PORT = "993", IMAP_USER = "bot@example.com", IMAP_PASS = "super-secret", IMAP_SECURE = "true" }

[sandbox_workspace_write]
network_access = true
```

注意必须放在顶层的 `mcp_servers` 表（带下划线）。保存后启动 Codex，执行 `codex mcp list` 验证注册情况。若出现启动超时，可适当提高 `startup_timeout_ms` 或手动运行 Node 程序排查错误。

## 许可证

MIT © 2025
