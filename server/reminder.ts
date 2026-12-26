import webpush from './webpush.ts';
import { formatDay, localDay, weekday, type Day } from '../shared/dates.ts';
import { byId, formatNumber, openDays, repeatSuggestion, sumHours } from '../shared/logic.ts';
import { holidayName } from '../shared/holidays.ts';
import type { ReminderLog, Settings } from '../shared/types.ts';
import type { Db } from './db.ts';

export interface Message {
  title: string;
  body: string;
  /** Tag, den ein Tippen auf die Nachricht öffnet */
  day?: Day;
  /** Beschriftung des Knopfs, der den letzten Arbeitstag übernimmt */
  repeat?: string;
}

/** Nach einem Neustart wird eine verpasste Erinnerung noch so lange nachgeholt. */
const CATCH_UP_MINUTES = 180;
/** Kam die Erinnerung nirgends an, folgt der nächste Versuch nach dieser Pause. */
const RETRY_MS = 5 * 60_000;

/** Liefert den Tag, an den jetzt erinnert werden soll, oder null. */
export function reminderDue(now: Date, s: Settings, lastSent: Day | undefined, booked: (day: Day) => number): Day | null {
  if (!s.reminderEnabled) return null;
  const day = localDay(now);
  if (day === lastSent || !s.reminderDays.includes(weekday(day)) || holidayName(day, s.region)) return null;
  const [h, m] = s.reminderTime.split(':').map(Number);
  const late = now.getHours() * 60 + now.getMinutes() - (h * 60 + m);
  return late < 0 || late > CATCH_UP_MINUTES || booked(day) >= s.targetHours ? null : day;
}

export function reminderMessage(db: Db, day: Day): Message {
  const { targetHours } = db.settings();
  const entries = db.entries();
  const centers = db.costCenters();
  const booked = sumHours(entries.filter((e) => e.day === day));
  const lines = [
    booked ? `Heute sind erst ${formatNumber(booked)} von ${formatNumber(targetHours)} h gebucht.` : 'Für heute ist noch nichts gebucht.',
  ];
  const others = openDays(entries, day, targetHours).filter((d) => d.day !== day).length;
  if (others) lines.push(others === 1 ? 'Ein weiterer Tag ist offen.' : `${others} weitere Tage sind offen.`);
  const msg: Message = { title: 'Zeiten eintragen', body: '', day };
  const s = booked ? null : repeatSuggestion(entries, centers, day);
  if (s) {
    const cc = byId(centers);
    const what = s.entries.map((e) => `${formatNumber(e.hours)} h ${cc.get(e.costCenterId)!.name}`).join(', ');
    msg.repeat = `Wie ${formatDay(s.from, { weekday: 'short' }).replace('.', '')} buchen`;
    lines.push(`Zuletzt: ${what}.`);
  }
  msg.body = lines.join(' ');
  return msg;
}

export class Notifier {
  private db: Db;
  private busy = false;
  private retryAt = 0;

  constructor(db: Db) {
    this.db = db;
    if (!db.get('vapid')) db.set('vapid', webpush.generateVAPIDKeys());
  }

  get publicKey(): string {
    return this.db.get<{ publicKey: string }>('vapid')!.publicKey;
  }

  /** Sendet an alle Geräte und an ntfy. Gibt zurück, wie viele Wege geklappt haben. */
  async send(msg: Message): Promise<{ sent: number; errors: string[] }> {
    const keys = this.db.get<{ publicKey: string; privateKey: string }>('vapid')!;
    const errors: string[] = [];
    let sent = 0;
    const jobs = this.db.subscriptions().map(async ({ endpoint, subscription }) => {
      try {
        await webpush.sendNotification(subscription, JSON.stringify(msg), {
          vapidDetails: { subject: 'https://github.com/Doxmen966/time-tracker', ...keys },
          TTL: 4 * 3600,
          urgency: 'high',
          timeout: 15_000,
        });
        sent++;
      } catch (e: any) {
        // 404/410: Das Gerät hat die Benachrichtigungen abbestellt.
        if (e?.statusCode === 404 || e?.statusCode === 410) this.db.removeSubscription(endpoint);
        errors.push(`Push: ${e?.statusCode ?? e?.message ?? e}`);
      }
    });
    const { ntfyUrl } = this.db.settings();
    if (ntfyUrl) jobs.push(this.ntfy(ntfyUrl).then(() => void sent++, (e) => void errors.push(`ntfy: ${e.message}`)));
    await Promise.all(jobs);
    for (const e of errors) console.error(`[Erinnerung] ${e}`);
    return { sent, errors };
  }

  /** Themen auf ntfy.sh kann jeder mitlesen, der den Namen kennt. Deshalb stehen hier keine Kostenstellen. */
  private async ntfy(url: string) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Title: 'Time-Tracker', Tags: 'clock6' },
      body: 'Bitte noch die Zeiten für heute eintragen.',
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  }

  async tick(now = new Date()) {
    const settings = this.db.settings();
    const day = reminderDue(now, settings, this.db.get('lastReminder'), (d) => sumHours(this.db.entries(d, d)));
    if (!day || this.busy || now.getTime() < this.retryAt) return;
    // Ohne Empfänger bleibt der Tag offen: Wer Nachrichten später am Abend einschaltet, wird noch erinnert.
    if (!this.db.subscriptions().length && !settings.ntfyUrl) return;
    this.busy = true;
    try {
      const { sent, errors } = await this.send(reminderMessage(this.db, day));
      this.db.set('reminderLog', { at: now.toISOString(), sent, errors } satisfies ReminderLog);
      if (sent) this.db.set('lastReminder', day);
      else this.retryAt = now.getTime() + RETRY_MS;
    } finally {
      this.busy = false;
    }
  }

  start() {
    return setInterval(() => void this.tick().catch((e) => console.error('[Erinnerung]', e)), 20_000);
  }
}
