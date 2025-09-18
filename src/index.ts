import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import nodemailer from "nodemailer";
import { ImapFlow } from "imapflow";
import type { MailboxLockObject } from "imapflow";
import { simpleParser, ParsedMail } from "mailparser";
import type { AddressObject } from "mailparser";
import "dotenv/config"; // 确保环境变量被加载

// 1. 定义工具的输入参数结构
const sendEmailInputSchema = z.object({
    to: z.string().email({ message: "无效的收件人邮箱地址" }),
    subject: z.string().describe("邮件主题"),
    text: z.string().optional().describe("纯文本邮件内容"),
    html: z.string().optional().describe("HTML 格式的邮件内容"),
});

const getEmailInputSchema = z.object({
    mailbox: z.string().min(1).optional().describe("要读取的邮箱文件夹，默认 INBOX"),
    uid: z.number().int().positive().describe("目标邮件的 UID"),
    markSeen: z.boolean().default(true).describe("读取后是否标记为已读，默认 true"),
});

type SendEmailArgs = z.infer<typeof sendEmailInputSchema>;
type GetEmailArgs = z.infer<typeof getEmailInputSchema>;

type TextContentBlock = {
    type: "text";
    text: string;
};


type ToolResponse = {
    content: TextContentBlock[];
    isError?: boolean;
};

const DEFAULT_MAILBOX = "INBOX";
const SUPPORTED_TOOLS = ["send_email", "get_email"] as const;
type ToolName = typeof SUPPORTED_TOOLS[number];

const sendEmailInputJsonSchema = {
    type: "object",
    properties: {
        to: {
            type: "string",
            format: "email",
            description: "收件人邮箱地址",
        },
        subject: {
            type: "string",
            description: "邮件主题",
        },
        text: {
            type: "string",
            description: "纯文本邮件内容",
        },
        html: {
            type: "string",
            description: "HTML 格式邮件内容",
        },
    },
    required: ["to", "subject"],
    additionalProperties: false,
} as const;

const getEmailInputJsonSchema = {
    type: "object",
    properties: {
        mailbox: {
            type: "string",
            description: "目标邮箱文件夹，默认 INBOX",
        },
        uid: {
            type: "integer",
            minimum: 1,
            description: "邮件 UID",
        },
        markSeen: {
            type: "boolean",
            default: true,
            description: "读取后是否标记为已读",
        },
    },
    required: ["uid"],
    additionalProperties: false,
} as const;

export const isSupportedTool = (name: string): name is ToolName => SUPPORTED_TOOLS.includes(name as ToolName);

export const createErrorResult = (stdout: string, stderr: string): ToolResponse => ({
    content: [
        {
            type: "text",
            text: stderr ? `${stdout}\n详情: ${stderr}` : stdout,
        },
    ],
    isError: true,
});

const toolHandlers: Record<ToolName, (rawArgs: unknown) => Promise<ToolResponse>> = {
    send_email: handleSendEmail,
    get_email: handleGetEmail,
};

export const parsePortNumber = (value: string | undefined, fallback: number): number => {
    if (!value) {
        return fallback;
    }

    const parsed = Number.parseInt(value, 10);
    return Number.isNaN(parsed) ? fallback : parsed;
};

export const addressToText = (address: AddressObject | AddressObject[] | undefined): string | null => {
    if (!address) {
        return null;
    }

    if (Array.isArray(address)) {
        return address.map((entry) => entry.text).join(", ");
    }

    return address.text;
};

// 2. 创建 MCP 服务器实例
const server = new Server(
    {
        name: "email-mcp",
        version: "1.0.0",
    },
    {
        capabilities: {
            tools: {},
        },
        instructions: "提供 send_email 和 get_email 两个工具，请在调用前确保 SMTP 与 IMAP 环境变量已配置。",
    }
);

// 3. 注册 `ListTools` 请求的处理器
//    当 AI 客户端询问服务器有什么能力时，这个处理器会被调用。
server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
        tools: [
            {
                name: "send_email",
                description: "发送一封电子邮件。",
                type: "function",
                inputSchema: sendEmailInputJsonSchema,
            },
            {
                name: "get_email",
                description: "通过 IMAP 获取指定 UID 的邮件内容。",
                type: "function",
                inputSchema: getEmailInputJsonSchema,
            },
        ],
    };
});

// 4. 注册 `CallTool` 请求的处理器
//    当 AI 客户端请求执行工具时，这个处理器会被调用。
server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const params = request.params;

    if (!params) {
        return createErrorResult("错误: 请求缺少参数", "缺少工具参数");
    }

    const toolName = params.name;

    if (!isSupportedTool(toolName)) {
        return createErrorResult(`错误: 未知的工具 '${toolName}'`, "工具不存在");
    }

    const handler = toolHandlers[toolName];
    const rawArgs = params.arguments ?? {};

    try {
        return await handler(rawArgs);
    } catch (error: unknown) {
        console.error("执行工具时出错:", error);
        const errorMessage = error instanceof Error ? error.message : String(error);
        return createErrorResult("工具执行失败。", errorMessage);
    }
});

export async function handleSendEmail(rawArgs: unknown): Promise<ToolResponse> {
    const args: SendEmailArgs = sendEmailInputSchema.parse(rawArgs ?? {});

    const smtpHost = process.env.SMTP_HOST;
    const smtpUser = process.env.SMTP_USER;
    const smtpPass = process.env.SMTP_PASS;

    if (!smtpHost || !smtpUser || !smtpPass) {
        return createErrorResult(
            "发送邮件失败。",
            "SMTP 配置缺失，请设置 SMTP_HOST、SMTP_USER、SMTP_PASS 环境变量。"
        );
    }

    const smtpPort = parsePortNumber(process.env.SMTP_PORT, 587);
    const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: {
            user: smtpUser,
            pass: smtpPass,
        },
    });

    const info = await transporter.sendMail({
        from: `"MCP Email Bot" <${smtpUser}>`,
        to: args.to,
        subject: args.subject,
        text: args.text,
        html: args.html,
    });

    console.log("邮件已发送: %s", info.messageId);

    const detailedMessage = `邮件已成功发送
收件人: ${args.to}
主题: ${args.subject}
邮件 ID: ${info.messageId}
已接受: ${info.accepted?.join(", ") || "无"}
已拒绝: ${info.rejected?.join(", ") || "无"}
服务器响应: ${info.response}`;

    return {
        content: [
            {
                type: "text",
                text: detailedMessage,
            },
        ],
    };
}

export async function handleGetEmail(rawArgs: unknown): Promise<ToolResponse> {
    const args: GetEmailArgs = getEmailInputSchema.parse(rawArgs ?? {});

    const imapHost = process.env.IMAP_HOST;
    const imapUser = process.env.IMAP_USER;
    const imapPass = process.env.IMAP_PASS;

    if (!imapHost || !imapUser || !imapPass) {
        return createErrorResult(
            "获取邮件失败。",
            "IMAP 配置缺失，请设置 IMAP_HOST、IMAP_USER、IMAP_PASS 环境变量。"
        );
    }

    const imapPort = parsePortNumber(process.env.IMAP_PORT, 993);
    const imapSecure = typeof process.env.IMAP_SECURE === "string"
        ? process.env.IMAP_SECURE.toLowerCase() === "true"
        : imapPort === 993;

    const client = new ImapFlow({
        host: imapHost,
        port: imapPort,
        secure: imapSecure,
        auth: {
            user: imapUser,
            pass: imapPass,
        },
    });

    const mailbox = args.mailbox ?? DEFAULT_MAILBOX;
    const markSeen = args.markSeen;

    let mailboxLock: MailboxLockObject | undefined;

    try {
        await client.connect();
        mailboxLock = await client.getMailboxLock(mailbox, { readOnly: !markSeen });

        const fetchResult = await client.fetchOne(
            args.uid,
            {
                uid: true,
                envelope: true,
                source: true,
                flags: true,
                internalDate: true,
                size: true,
            },
            { uid: true }
        );

        if (!fetchResult || !fetchResult.source) {
            return createErrorResult(
                "获取邮件失败。",
                `未找到 UID 为 ${args.uid} 的邮件`
            );
        }

        const parsed: ParsedMail = await simpleParser(fetchResult.source);

        if (markSeen) {
            await client.messageFlagsAdd(args.uid, ["\\Seen"], { uid: true });
        }

        const fromText = addressToText(parsed.from);
        const toText = addressToText(parsed.to);
        const ccText = addressToText(parsed.cc);
        const bccText = addressToText(parsed.bcc);
        const replyToText = addressToText(parsed.replyTo);
        const htmlContent = typeof parsed.html === "string" ? parsed.html : null;
        const textContent = parsed.text ?? null;

        // 构建详细的邮件内容文本
        const detailedMessage = `
邮件详情:
-----------
UID: ${fetchResult.uid}
邮箱: ${mailbox}
主题: ${parsed.subject ?? "(无)"}
发件人: ${fromText ?? "(无)"}
收件人: ${toText ?? "(无)"}
抄送: ${ccText ?? "(无)"}
密送: ${bccText ?? "(无)"}
日期: ${parsed.date instanceof Date ? parsed.date.toISOString() : "(无)"}
邮件ID: ${parsed.messageId ?? "(无)"}
标记: ${fetchResult.flags ? Array.from(fetchResult.flags).join(", ") : "(无)"}
大小: ${fetchResult.size ? `${fetchResult.size} 字节` : "(未知)"}
附件数: ${parsed.attachments.length}

邮件正文:
-----------
${textContent ?? "(无纯文本内容)"}

HTML内容:
-----------
${htmlContent ? "包含HTML内容" : "(无HTML内容)"}
`.trim();

        return {
            content: [
                {
                    type: "text",
                    text: detailedMessage,
                },
            ],
        };
    } catch (error) {
        console.error("获取邮件失败:", error);
        return createErrorResult(
            "获取邮件失败。",
            `获取邮件失败: ${error instanceof Error ? error.message : String(error)}`
        );
    } finally {
        if (mailboxLock) {
            mailboxLock.release();
        }

        if (client.usable) {
            await client.logout().catch((logoutError: unknown) => {
                console.warn("IMAP 连接退出时出错:", logoutError);
            });
        } else {
            client.close();
        }
    }
}

// 5. 启动服务器并监听标准输入/输出
async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.log("邮件 MCP 服务器已启动，等待客户端连接...");
}

if (process.env.NODE_ENV !== "test") {
    void main();
}
