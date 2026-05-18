// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — Firebase Cloud Messaging Service
// Notifications are ORDERS, not requests.
// The system tells you what to do. You comply or get penalized.
// ═══════════════════════════════════════════════════════════════

import admin from 'firebase-admin';

const projectId = process.env.FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

const isConfigured = !!(projectId && clientEmail && privateKey);

if (isConfigured && !admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId,
      clientEmail,
      privateKey,
    }),
  });
}

export type NotificationPriority = 'high' | 'normal';

export interface PushNotificationPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
  priority?: NotificationPriority;
}

export interface SendPushResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

/**
 * Map notification tone to display configuration.
 * ORDER = red/urgent, WARNING = orange, CONSEQUENCE = dark, CONFIRM = green
 */
const TONE_CONFIG: Record<string, { icon: string; color: string; sound: string }> = {
  ORDER: { icon: 'ic_order', color: '#FF3B30', sound: 'urgent.wav' },
  WARNING: { icon: 'ic_warning', color: '#FF9500', sound: 'warning.wav' },
  CONSEQUENCE: { icon: 'ic_consequence', color: '#1C1C1E', sound: 'consequence.wav' },
  CONFIRM: { icon: 'ic_confirm', color: '#34C759', sound: 'default' },
};

/**
 * Send a push notification to a specific device token.
 */
export async function sendPushNotification(
  token: string,
  payload: PushNotificationPayload,
  tone: string = 'ORDER',
): Promise<SendPushResult> {
  if (!isConfigured) {
    console.log(`[DEV] Push notification to ${token}: ${payload.title} — ${payload.body}`);
    return { success: true, messageId: `dev_${Date.now()}` };
  }

  const toneConfig = TONE_CONFIG[tone] || TONE_CONFIG.ORDER;

  try {
    const message: admin.messaging.Message = {
      token,
      notification: {
        title: payload.title,
        body: payload.body,
      },
      data: {
        ...payload.data,
        tone,
        click_action: 'OPEN_APP',
      },
      android: {
        priority: payload.priority === 'high' ? 'high' : 'normal',
        notification: {
          color: toneConfig.color,
          sound: toneConfig.sound,
          channelId: `connector_${tone.toLowerCase()}`,
        },
      },
      apns: {
        payload: {
          aps: {
            sound: toneConfig.sound,
            badge: 1,
          },
        },
      },
    };

    const messageId = await admin.messaging().send(message);
    return { success: true, messageId };
  } catch (error: any) {
    console.error('[FCM] Send error:', error.message);

    // Handle invalid token (user uninstalled app, etc.)
    if (error.code === 'messaging/registration-token-not-registered') {
      return { success: false, error: 'token_expired' };
    }

    return { success: false, error: error.message };
  }
}

/**
 * Send push to multiple device tokens (batch).
 */
export async function sendPushToMultiple(
  tokens: string[],
  payload: PushNotificationPayload,
  tone: string = 'ORDER',
): Promise<{ successCount: number; failureCount: number; expiredTokens: string[] }> {
  if (!isConfigured) {
    console.log(`[DEV] Push to ${tokens.length} devices: ${payload.title}`);
    return { successCount: tokens.length, failureCount: 0, expiredTokens: [] };
  }

  const toneConfig = TONE_CONFIG[tone] || TONE_CONFIG.ORDER;
  const expiredTokens: string[] = [];

  const message: admin.messaging.MulticastMessage = {
    tokens,
    notification: {
      title: payload.title,
      body: payload.body,
    },
    data: {
      ...payload.data,
      tone,
      click_action: 'OPEN_APP',
    },
    android: {
      priority: 'high',
      notification: {
        color: toneConfig.color,
        sound: toneConfig.sound,
        channelId: `connector_${tone.toLowerCase()}`,
      },
    },
    apns: {
      payload: {
        aps: {
          sound: toneConfig.sound,
          badge: 1,
        },
      },
    },
  };

  try {
    const response = await admin.messaging().sendEachForMulticast(message);

    response.responses.forEach((resp, idx) => {
      if (!resp.success && resp.error?.code === 'messaging/registration-token-not-registered') {
        expiredTokens.push(tokens[idx]);
      }
    });

    return {
      successCount: response.successCount,
      failureCount: response.failureCount,
      expiredTokens,
    };
  } catch (error: any) {
    console.error('[FCM] Batch send error:', error.message);
    return { successCount: 0, failureCount: tokens.length, expiredTokens: [] };
  }
}

/**
 * Check if Firebase is configured.
 */
export function isFirebaseConfigured(): boolean {
  return isConfigured;
}
