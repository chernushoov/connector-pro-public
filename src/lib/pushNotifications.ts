// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — Server Push Notifications
// Bridges the notification system to Firebase FCM.
// Notifications are ORDERS. The system speaks. User obeys.
// ═══════════════════════════════════════════════════════════════

import { db } from '@/lib/db';
import { sendPushNotification, sendPushToMultiple } from '@/services/firebaseService';

type NotificationTone = 'ORDER' | 'WARNING' | 'CONSEQUENCE' | 'CONFIRM';

interface SystemNotification {
  recipientId: string;
  recipientType: 'WORKER' | 'EMPLOYER';
  tone: NotificationTone;
  message: string;
  matchId?: string;
  data?: Record<string, string>;
}

/**
 * Send a system notification: persists to DB + sends FCM push.
 */
export async function sendSystemNotification(notification: SystemNotification): Promise<void> {
  // 1. Persist notification to DB
  await db.notification.create({
    data: {
      recipientType: notification.recipientType,
      recipientId: notification.recipientId,
      tone: notification.tone,
      message: notification.message,
      matchId: notification.matchId || null,
    },
  });

  // 2. Get active device tokens for this user
  const tokens = await db.deviceToken.findMany({
    where: {
      userId: notification.recipientId,
      userType: notification.recipientType,
      active: true,
    },
  });

  if (tokens.length === 0) return;

  // 3. Build push payload based on tone
  const title = getToneTitle(notification.tone);
  const payload = {
    title,
    body: notification.message,
    data: {
      matchId: notification.matchId || '',
      tone: notification.tone,
      ...notification.data,
    },
    priority: notification.tone === 'ORDER' ? 'high' as const : 'normal' as const,
  };

  // 4. Send push(es)
  if (tokens.length === 1) {
    const result = await sendPushNotification(tokens[0].token, payload, notification.tone);
    if (result.error === 'token_expired') {
      await db.deviceToken.update({
        where: { id: tokens[0].id },
        data: { active: false },
      });
    }
  } else {
    const tokenStrings = tokens.map(t => t.token);
    const result = await sendPushToMultiple(tokenStrings, payload, notification.tone);

    // Deactivate expired tokens
    if (result.expiredTokens.length > 0) {
      await db.deviceToken.updateMany({
        where: { token: { in: result.expiredTokens } },
        data: { active: false },
      });
    }
  }
}

/**
 * Map tone to notification title.
 */
function getToneTitle(tone: NotificationTone): string {
  switch (tone) {
    case 'ORDER': return 'Connector: Action Required';
    case 'WARNING': return 'Connector: Warning';
    case 'CONSEQUENCE': return 'Connector: Penalty Applied';
    case 'CONFIRM': return 'Connector: Confirmed';
  }
}
