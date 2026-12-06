import type { IMailerAdapter, SendMagicLinkEmailParams } from "./mailerAdapter.interface.js";
import { env } from "../../config/env.config.js";

export class ResendMailerAdapter implements IMailerAdapter {
  async sendMagicLinkEmail({ to, name, magicLinkUrl, purpose }: SendMagicLinkEmailParams): Promise<void> {
    if (!env.MAILER_API_KEY) {
      throw new Error("MAILER_API_KEY is required when NODE_ENV=production");
    }

    const subject = purpose === "register"
      ? "Complete your ASF registration"
      : "Sign in to ASF";
    const escapedName = name
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.MAILER_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.MAIL_FROM_ADDRESS,
        to: [to],
        subject,
        html: `<p>Hello ${escapedName},</p><p><a href="${magicLinkUrl}">Continue</a></p><p>This link expires in 15 minutes.</p>`,
      }),
    });

    if (!response.ok) {
      throw new Error(`Magic-link email delivery failed with status ${response.status}`);
    }
  }
}
