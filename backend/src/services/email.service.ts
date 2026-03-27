import { randomBytes } from "node:crypto";

import nodemailer, { type SentMessageInfo, type Transporter } from "nodemailer";
import type { PrismaClient } from "@prisma/client";

type EmailServiceDeps = {
  prisma: PrismaClient;
};

type SendResult = {
  messageId: string;
  accepted: string[];
  rejected: string[];
  response?: string;
};

class EmailServiceError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "EmailServiceError";
  }
}

function requiredEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new EmailServiceError(500, `Missing required environment variable: ${name}`, "EMAIL_CONFIG_MISSING");
  return v;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function toBool(v: unknown, fallback = false): boolean {
  if (v == null) return fallback;
  const s = String(v).trim().toLowerCase();
  if (s === "true" || s === "1" || s === "yes") return true;
  if (s === "false" || s === "0" || s === "no") return false;
  return fallback;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function isTransientSmtpError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const anyErr = err as any;
  const code = typeof anyErr.code === "string" ? anyErr.code : "";
  const responseCode = typeof anyErr.responseCode === "number" ? anyErr.responseCode : 0;

  // Common network/transient SMTP conditions.
  if (["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "EPIPE", "ENOTFOUND"].includes(code)) return true;
  if (responseCode >= 400 && responseCode < 600) return true; // 4xx/5xx SMTP responses can be transient
  return false;
}

function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function buildButton(href: string, label: string): string {
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 16px 0;">
      <tr>
        <td align="center" bgcolor="#0EA5E9" style="border-radius: 8px;">
          <a href="${href}" style="display: inline-block; padding: 12px 18px; font-family: Arial, sans-serif; font-size: 14px; color: #ffffff; text-decoration: none; font-weight: 700;">
            ${escapeHtml(label)}
          </a>
        </td>
      </tr>
    </table>
  `;
}

function wrapTemplate(opts: {
  title: string;
  preheader: string;
  bodyHtml: string;
  footerHtml?: string;
}): string {
  const appName = escapeHtml(process.env.APP_NAME ?? "ARSO Standards");
  const brand = escapeHtml(process.env.EMAIL_BRAND_NAME ?? "ARSO");

  return `
  <!doctype html>
  <html>
  <head>
    <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(opts.title)}</title>
    <style>
      .container { max-width: 640px; margin: 0 auto; padding: 24px; font-family: Arial, sans-serif; color: #0f172a; }
      .card { border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; background: #ffffff; }
      .muted { color: #475569; font-size: 13px; line-height: 1.5; }
      .hr { border-top: 1px solid #e2e8f0; margin: 16px 0; }
      .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace; font-size: 12px; word-break: break-all; }
      .h1 { font-size: 18px; margin: 0 0 8px; }
    </style>
  </head>
  <body style="background:#f8fafc; margin:0; padding:0;">
    <span style="display:none!important; visibility:hidden; opacity:0; color:transparent; height:0; width:0;">
      ${escapeHtml(opts.preheader)}
    </span>
    <div class="container">
      <div style="display:flex; align-items:center; gap:10px; margin-bottom: 14px;">
        <div style="width: 36px; height: 36px; border-radius: 10px; background: #0EA5E9;"></div>
        <div>
          <div style="font-weight:700; font-size:14px;">${brand}</div>
          <div class="muted">${appName}</div>
        </div>
      </div>

      <div class="card">
        ${opts.bodyHtml}
        <div class="hr"></div>
        <div class="muted">
          ${opts.footerHtml ?? "If you didn’t request this email, you can safely ignore it."}
        </div>
      </div>

      <div class="muted" style="margin-top: 14px;">
        This email was sent automatically. Please do not reply.
      </div>
    </div>
  </body>
  </html>
  `;
}

export class EmailService {
  private prisma: PrismaClient;
  private transporter: Transporter<SentMessageInfo> | null = null;

  constructor(deps: EmailServiceDeps) {
    this.prisma = deps.prisma;
  }

  /**
   * Sends a magic-link email.
   *
   * Note: For security, this sends ONLY the one-time session token in the link.
   * `accessToken`/`refreshToken` are accepted for integration convenience (e.g., future deep-link flows),
   * but they are intentionally NOT placed into URLs or email content.
   */
  async sendMagicLink(
    email: string,
    token: string,
    _accessToken: string,
    _refreshToken: string,
  ): Promise<SendResult> {
    this.validateEmailConfig();

    const to = normalizeEmail(email);
    if (!isValidEmail(to)) throw new EmailServiceError(400, "Invalid email", "EMAIL_INVALID");
    if (!token || token.length < 16) throw new EmailServiceError(400, "Invalid token", "TOKEN_INVALID");

    const magicUrl = this.buildMagicLinkUrl(token);
    const expiryDays = 4;

    const subject = process.env.MAGIC_LINK_EMAIL_SUBJECT ?? "Your sign-in link";
    const bodyHtml = `
      <div class="h1"><strong>Sign in to your account</strong></div>
      <div class="muted">
        Use the button below to sign in. This link will expire in approximately <strong>${expiryDays} days</strong>.
      </div>
      ${buildButton(magicUrl, "Sign in")}

      <div class="muted">
        <strong>Security tips:</strong>
        <ul>
          <li>Never share this link.</li>
          <li>If you didn’t request it, ignore this email.</li>
          <li>If you suspect abuse, contact support.</li>
        </ul>
      </div>

      <div class="muted">
        If the button doesn’t work, copy and paste this link into your browser:
      </div>
      <div class="mono">${escapeHtml(magicUrl)}</div>
    `;

    const html = wrapTemplate({
      title: subject,
      preheader: "Your secure sign-in link.",
      bodyHtml,
    });

    const from = requiredEnv("SMTP_FROM");
    const started = Date.now();
    const result = await this.sendWithRetry({
      to,
      from,
      subject,
      html,
      text: `Sign in using this link (expires in ~${expiryDays} days): ${magicUrl}`,
      type: "magic_link",
    });

    await this.logEmailSent(to, "magic_link", {
      messageId: result.messageId,
      elapsedMs: Date.now() - started,
    });

    return result;
  }

  async sendReportDownloadLink(email: string, reportId: string, expiresAt: Date): Promise<SendResult> {
    this.validateEmailConfig();

    const to = normalizeEmail(email);
    if (!isValidEmail(to)) throw new EmailServiceError(400, "Invalid email", "EMAIL_INVALID");
    if (!reportId) throw new EmailServiceError(400, "Missing reportId", "REPORT_ID_MISSING");

    const link = this.buildReportDownloadUrl(reportId);
    const subject = process.env.REPORT_EMAIL_SUBJECT ?? "Your report is ready";

    const bodyHtml = `
      <div class="h1"><strong>Your report is ready</strong></div>
      <div class="muted">
        Your download link will expire on <strong>${escapeHtml(expiresAt.toISOString())}</strong>.
      </div>
      ${buildButton(link, "Download report")}

      <div class="muted">
        If the button doesn’t work, copy and paste this link into your browser:
      </div>
      <div class="mono">${escapeHtml(link)}</div>
    `;

    const html = wrapTemplate({
      title: subject,
      preheader: "Download your report.",
      bodyHtml,
    });

    const from = requiredEnv("SMTP_FROM");
    const started = Date.now();
    const result = await this.sendWithRetry({
      to,
      from,
      subject,
      html,
      text: `Download your report (expires ${expiresAt.toISOString()}): ${link}`,
      type: "report_download",
    });

    await this.logEmailSent(to, "report_download", {
      reportId,
      messageId: result.messageId,
      elapsedMs: Date.now() - started,
    });

    return result;
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  private createTransporter(): Transporter<SentMessageInfo> {
    const host = requiredEnv("SMTP_HOST");
    const port = Number(process.env.SMTP_PORT ?? 587);
    const secure = toBool(process.env.SMTP_SECURE, port === 465);

    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    const rejectUnauthorized = toBool(process.env.SMTP_TLS_REJECT_UNAUTHORIZED, true);

    const maxConnections = Number(process.env.SMTP_POOL_MAX_CONNECTIONS ?? 5);
    const maxMessages = Number(process.env.SMTP_POOL_MAX_MESSAGES ?? 50);

    const transportOptions = {
      host,
      port,
      secure,
      pool: true,
      maxConnections: Number.isFinite(maxConnections) ? maxConnections : 5,
      maxMessages: Number.isFinite(maxMessages) ? maxMessages : 50,
      auth: user && pass ? { user, pass } : undefined,
      tls: {
        rejectUnauthorized,
      },
      connectionTimeout: Number(process.env.SMTP_CONNECTION_TIMEOUT_MS ?? 10_000),
      greetingTimeout: Number(process.env.SMTP_GREETING_TIMEOUT_MS ?? 10_000),
      socketTimeout: Number(process.env.SMTP_SOCKET_TIMEOUT_MS ?? 20_000),
    } as const;

    return nodemailer.createTransport(transportOptions);
  }

  private validateEmailConfig(): void {
    requiredEnv("SMTP_HOST");
    requiredEnv("SMTP_FROM");

    const port = Number(process.env.SMTP_PORT ?? 587);
    if (!Number.isFinite(port) || port <= 0) throw new EmailServiceError(500, "Invalid SMTP_PORT", "EMAIL_CONFIG_INVALID");

    // If one auth part is set, require both.
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;
    if ((user && !pass) || (!user && pass)) {
      throw new EmailServiceError(500, "SMTP_USER and SMTP_PASS must be set together", "EMAIL_CONFIG_INVALID");
    }

    if (!this.transporter) this.transporter = this.createTransporter();
  }

  private buildMagicLinkUrl(token: string): string {
    const base = (process.env.FRONTEND_URL ?? process.env.APP_URL ?? "").trim();
    if (!base) throw new EmailServiceError(500, "Missing FRONTEND_URL/APP_URL for magic links", "EMAIL_CONFIG_MISSING");

    const url = new URL("/magic", base);
    url.searchParams.set("token", token);
    return url.toString();
  }

  private buildReportDownloadUrl(reportId: string): string {
    const base = (process.env.FRONTEND_URL ?? process.env.APP_URL ?? "").trim();
    if (!base) throw new EmailServiceError(500, "Missing FRONTEND_URL/APP_URL for report links", "EMAIL_CONFIG_MISSING");

    const url = new URL("/reports/download", base);
    url.searchParams.set("id", reportId);
    return url.toString();
  }

  private async sendWithRetry(input: {
    to: string;
    from: string;
    subject: string;
    html: string;
    text: string;
    type: "magic_link" | "report_download";
  }): Promise<SendResult> {
    const transporter = this.transporter ?? this.createTransporter();

    const maxAttempts = Number(process.env.EMAIL_SEND_MAX_ATTEMPTS ?? 3);
    const baseDelayMs = Number(process.env.EMAIL_SEND_RETRY_BASE_DELAY_MS ?? 400);

    let lastErr: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const info: SentMessageInfo = await transporter.sendMail({
          from: input.from,
          to: input.to,
          subject: input.subject,
          html: input.html,
          text: input.text,
          headers: {
            "X-ARSO-Email-Type": input.type,
            "X-ARSO-Request-Id": randomBytes(8).toString("hex"),
          },
        });

        return {
          messageId: (info as any).messageId ?? "",
          accepted: Array.isArray((info as any).accepted) ? (info as any).accepted : [],
          rejected: Array.isArray((info as any).rejected) ? (info as any).rejected : [],
          response: (info as any).response,
        };
      } catch (err) {
        lastErr = err;
        const transient = isTransientSmtpError(err);

        // Best-effort logging of failure per attempt.
        await this.logEmailSent(input.to, `${input.type}_attempt_failed`, {
          attempt,
          transient,
          error: String(err),
        }).catch(() => {});

        if (!transient || attempt === maxAttempts) break;

        const jitter = Math.floor(Math.random() * 200);
        const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
        await sleep(delay);
      }
    }

    throw new EmailServiceError(502, "Failed to send email", "EMAIL_SEND_FAILED", { error: String(lastErr) });
  }

  private async logEmailSent(to: string, type: string, details?: Record<string, unknown>): Promise<void> {
    // Email tracking is implemented via AuditLog for now.
    // If you later add an EmailLog table, this becomes a good insertion point.
    await this.prisma.auditLog.create({
      data: {
        action: type.startsWith("report") ? "REPORT_DOWNLOAD" : "TOKEN_REQUEST",
        details: {
          email: to,
          type,
          ...details,
        },
      },
    });
  }
}

