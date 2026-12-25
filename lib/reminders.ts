import type { AppDataStore } from './store/types.js';
import type { LanguageCode } from './types.js';

function reminderCopy(lang: LanguageCode, awb: string): string {
  switch (lang) {
    case 'TA':
      return `நினைவூட்டல்: உங்கள் COD பார்சல் (${awb}) டெலிவரிக்கு உங்கள் பதிலுக்காக காத்திருக்கிறோம். புதிய தேதி அல்லது முகவரி மாற்றம் தேவைப்பட்டால் தெரிவிக்கவும். நிறுத்த "STOP" என பதிலளிக்கவும்.`;
    case 'HI':
      return `रिमाइंडर: आपके COD ऑर्डर (${awb}) के लिए हम आपके उत्तर की प्रतीक्षा कर रहे हैं। कृपया अपनी पसंदीदा डिलीवरी तारीख या पता बताएं। संदेश रोकने के लिए STOP लिखें।`;
    case 'HINGLISH':
      return `Reminder: Aapke COD order (${awb}) ke liye hum aapke reply ka wait kar rahe hain. Re-attempt slot ya address update batayein. Rokne ke liye STOP reply karein.`;
    default:
      return `Reminder: We are awaiting your reply for COD shipment ${awb}. Please share a preferred future delivery slot or corrected address. Reply STOP to opt out.`;
  }
}

/**
 * Persistent DB-backed reminder executor intended for Vercel Cron (POST /api/reminders/process).
 * Honors STOP opt-out, resolved status, human takeover, and strictly enforces max 1 reminder.
 */
export async function processDueReminders(store: AppDataStore, nowIso = new Date().toISOString()): Promise<{
  checked: number;
  sent: number;
  cancelled: number;
}> {
  const due = await store.listDueReminders(nowIso);
  let sent = 0;
  let cancelled = 0;

  for (const job of due) {
    const conv = await store.getConversationById(job.conversationId);
    const shipment = await store.getShipmentById(job.shipmentId);
    if (!conv || !shipment) {
      await store.updateReminderJob(job.id, {
        status: 'CANCELLED_POLICY',
        cancelledAt: nowIso,
        cancelReason: 'Conversation or shipment missing',
      });
      cancelled += 1;
      continue;
    }

    if (conv.optedOut || shipment.optedOut) {
      await store.updateReminderJob(job.id, {
        status: 'CANCELLED_OPT_OUT',
        cancelledAt: nowIso,
        cancelReason: 'Customer opted out',
      });
      cancelled += 1;
      continue;
    }

    if (conv.status === 'RESOLVED' || conv.status === 'CLOSED' || conv.status === 'ESCALATED' || conv.humanTakeover) {
      await store.updateReminderJob(job.id, {
        status: 'CANCELLED_RESOLVED',
        cancelledAt: nowIso,
        cancelReason: `Conversation status is ${conv.status}`,
      });
      cancelled += 1;
      continue;
    }

    const brand = await store.getBrandById(shipment.brandId);
    const maxAllowed = Math.min(1, brand?.configuration.maxReminders ?? 1);
    if (job.attemptNumber > maxAllowed) {
      await store.updateReminderJob(job.id, {
        status: 'CANCELLED_POLICY',
        cancelledAt: nowIso,
        cancelReason: 'Max reminder policy enforced',
      });
      cancelled += 1;
      continue;
    }

    const text = reminderCopy(conv.language, shipment.awb);
    await store.addMessage({
      conversationId: conv.id,
      sender: 'AI_AGENT',
      text,
      maskedText: text,
      language: conv.language,
      idempotencyKey: `reminder-${job.id}`,
      metadataSafe: { reminderJobId: job.id, attemptNumber: job.attemptNumber },
    });

    await store.updateReminderJob(job.id, {
      status: 'SENT',
      sentAt: nowIso,
    });

    await store.addTimelineEvent({
      shipmentId: shipment.id,
      eventType: 'REMINDER_SENT',
      actor: 'cron_reminder_runner',
      status: 'INFO',
      summary: `Single policy-compliant reminder sent (${conv.language}).`,
      metadataSafe: { reminderJobId: job.id, attemptNumber: job.attemptNumber },
    });

    sent += 1;
  }

  return { checked: due.length, sent, cancelled };
}
