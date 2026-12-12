import nodemailer, { type Transporter } from "nodemailer";

export interface EmailMessage {
  to: string | string[];
  cc?: string[];
  subject: string;
  html: string;
  text?: string;
  fromName?: string;
  fromEmail?: string;
}

export interface EmailProvider {
  send(message: EmailMessage): Promise<{ messageId: string; sandboxed: boolean }>;
}

export class SmtpEmailAdapter implements EmailProvider {
  private readonly transporter: Transporter;
  private readonly sandboxMode: boolean;
  private readonly sandboxTo: string;
  private readonly defaultFromName: string;
  private readonly defaultFromEmail: string;

  constructor() {
    this.sandboxMode = process.env.EMAIL_SANDBOX_MODE !== "false";
    this.sandboxTo = process.env.EMAIL_SANDBOX_TO ?? "dev-inbox@localhost";
    this.defaultFromName = process.env.SMTP_FROM_NAME ?? "HRMS Platform";
    this.defaultFromEmail = process.env.SMTP_FROM_EMAIL ?? "no-reply@hrms.local";

    this.transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST ?? "localhost",
      port: Number(process.env.SMTP_PORT ?? 1025),
      secure: process.env.SMTP_SECURE === "true",
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" }
        : undefined,
    });
  }

  async send(
    message: EmailMessage
  ): Promise<{ messageId: string; sandboxed: boolean }> {
    const originalTo = Array.isArray(message.to)
      ? message.to.join(", ")
      : message.to;

    const to = this.sandboxMode ? this.sandboxTo : originalTo;
    const cc = this.sandboxMode ? undefined : message.cc;
    const subject = this.sandboxMode
      ? `[SANDBOX -> ${originalTo}] ${message.subject}`
      : message.subject;

    const fromName = message.fromName ?? this.defaultFromName;
    const fromEmail = message.fromEmail ?? this.defaultFromEmail;

    const info = await this.transporter.sendMail({
      from: `"${fromName}" <${fromEmail}>`,
      to,
      cc,
      subject,
      html: message.html,
      text: message.text,
    });

    return {
      messageId: String(info.messageId ?? ""),
      sandboxed: this.sandboxMode,
    };
  }
}
