export interface SmsMessage {
  mobileNumber: string;
  body: string;
  templateId?: string;
}

export interface SmsProvider {
  send(message: SmsMessage): Promise<{ providerId: string; sandboxed: boolean }>;
}

/**
 * Safe sandbox SMS adapter for local/staging testing.
 * Production deployments inject MSG91, Teleogix, or Twilio credentials per tenant.
 */
export class SandboxSmsAdapter implements SmsProvider {
  async send(
    message: SmsMessage
  ): Promise<{ providerId: string; sandboxed: boolean }> {
    const masked =
      message.mobileNumber.length > 4
        ? `XXXXXX${message.mobileNumber.slice(-4)}`
        : "XXXX";
    return {
      providerId: `sandbox-sms-${masked}-${Date.now()}`,
      sandboxed: true,
    };
  }
}
