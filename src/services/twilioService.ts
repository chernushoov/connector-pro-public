// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — Twilio Verify Service
// Handles SMS OTP via Twilio Verify API
// Falls back to dev mode (console log) if credentials missing
// ═══════════════════════════════════════════════════════════════

import Twilio from 'twilio';

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
const verifyServiceSid = process.env.TWILIO_VERIFY_SERVICE_SID;

const isConfigured = !!(accountSid && authToken && verifyServiceSid);

let client: ReturnType<typeof Twilio> | null = null;
if (isConfigured) {
  client = Twilio(accountSid, authToken);
}

export type VerificationStatus = 'pending' | 'approved' | 'canceled' | 'failed';

export interface SendCodeResult {
  success: boolean;
  status: VerificationStatus | 'dev';
  devCode?: string;
}

export interface CheckCodeResult {
  success: boolean;
  valid: boolean;
  status: VerificationStatus | 'dev';
}

/**
 * Send OTP code to a phone number via Twilio Verify.
 * In dev mode (no Twilio credentials), generates and logs a code.
 */
export async function sendVerificationCode(phone: string): Promise<SendCodeResult> {
  if (!isConfigured || !client) {
    // Dev fallback: generate code locally
    const devCode = String(Math.floor(100000 + Math.random() * 900000));
    console.log(`[DEV] OTP for ${phone}: ${devCode}`);
    return { success: true, status: 'dev', devCode };
  }

  try {
    const verification = await client.verify.v2
      .services(verifyServiceSid!)
      .verifications.create({ to: phone, channel: 'sms' });

    return {
      success: true,
      status: verification.status as VerificationStatus,
    };
  } catch (error: any) {
    console.error('[Twilio] Send verification error:', error.message);
    return { success: false, status: 'failed' };
  }
}

/**
 * Check OTP code against Twilio Verify.
 * In dev mode, checks against the code stored in AuthSession.
 */
export async function checkVerificationCode(
  phone: string,
  code: string
): Promise<CheckCodeResult> {
  if (!isConfigured || !client) {
    // Dev mode: caller must validate code manually
    return { success: true, valid: false, status: 'dev' };
  }

  try {
    const verificationCheck = await client.verify.v2
      .services(verifyServiceSid!)
      .verificationChecks.create({ to: phone, code });

    return {
      success: true,
      valid: verificationCheck.status === 'approved',
      status: verificationCheck.status as VerificationStatus,
    };
  } catch (error: any) {
    console.error('[Twilio] Check verification error:', error.message);
    return { success: false, valid: false, status: 'failed' };
  }
}

/**
 * Check if Twilio is configured for production use.
 */
export function isTwilioConfigured(): boolean {
  return isConfigured;
}
