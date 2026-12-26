import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { addDays, isDay, localDay } from '../shared/dates.ts';
import { repeatSuggestion } from '../shared/logic.ts';
import type { AppData, ReminderLog } from '../shared/types.ts';
import { InvalidInput, checkBatch, checkCostCenter, checkImport, checkSettings, checkTargets } from '../shared/validate.ts';
import { Auth, SESSION_SECONDS } from './auth.ts';
import type { Db } from './db.ts';
import { toCsv, toXlsx } from './export.ts';
import type { Notifier } from './reminder.ts';

const COOKIE = 'time_tracker_session';

async function body(c: Context): Promise<any> {
  // Fremde Seiten können ohne CORS-Freigabe kein JSON schicken, das schließt Formular-Tricks aus.
  if (!c.req.header('content-type')?.startsWith('application/json')) throw new InvalidInput('JSON erwartet');
  const data = await c.req.json().catch(() => null);
  if (!data || typeof data !== 'object') throw new InvalidInput('Ungültige Anfrage');
  return data;
}

function checkPassword(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length < 8) throw new InvalidInput('Das Passwort braucht mindestens 8 Zeichen.');
  if (raw.length > 200) throw new InvalidInput('Das Passwort ist zu lang.');
  return raw;
}

export function createApp(db: Db, notifier: Notifier, envPassword?: string) {
  const auth = new Auth(db, envPassword);
  const app = new Hono();

  app.use(compress());
  app.use(
    secureHeaders({
      // HTTPS übernimmt der vorgeschaltete Proxy, im Heimnetz läuft die App auch über HTTP.
      strictTransportSecurity: false,
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'", 'data:'],
        frameAncestors: ["'self'"],
      },
    }),
  );
  app.use('/api/*', bodyLimit({ maxSize: 10 * 1024 * 1024 }));
  app.use('/api/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });

  app.onError((e, c) => {
    if (e instanceof InvalidInput) return c.json({ error: e.message }, 400);
    console.error(e);
    return c.json({ error: 'Auf dem Server ist etwas schiefgelaufen.' }, 500);
  });

  const login = (c: Context) =>
    setCookie(c, COOKIE, auth.createSession(), {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: SESSION_SECONDS,
      secure: c.req.header('x-forwarded-proto') === 'https',
    });

  app.get('/api/health', (c) => c.json({ ok: true }));
  app.get('/api/status', (c) =>
    c.json({ configured: auth.configured, loggedIn: auth.valid(getCookie(c, COOKIE)) }),
  );

  app.post('/api/setup', async (c) => {
    const pw = checkPassword((await body(c)).password);
    if (auth.configured) return c.json({ error: 'Es gibt schon ein Passwort.' }, 409);
    await auth.setPassword(pw);
    login(c);
    return c.json({ ok: true });
  });

  app.post('/api/login', async (c) => {
    if (auth.blocked) return c.json({ error: 'Zu viele Versuche. Bitte warte 5 Minuten.' }, 429);
    const { password } = await body(c);
    if (typeof password !== 'string' || password.length > 200 || !(await auth.verify(password))) {
      auth.fail();
      return c.json({ error: 'Das Passwort stimmt nicht.' }, 403);
    }
    login(c);
    return c.json({ ok: true });
  });

  // Ab hier nur noch angemeldet
  app.use('/api/*', async (c, next) => {
    if (!auth.valid(getCookie(c, COOKIE))) return c.json({ error: 'Bitte melde dich an.' }, 401);
    await next();
  });

  app.post('/api/logout', (c) => {
    auth.destroy(getCookie(c, COOKIE));
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  app.post('/api/password', async (c) => {
    const { current, password } = await body(c);
    if (auth.envPassword) return c.json({ error: 'Das Passwort ist im Container über APP_PASSWORD festgelegt.' }, 409);
    if (auth.blocked) return c.json({ error: 'Zu viele Versuche. Bitte warte 5 Minuten.' }, 429);
    if (typeof current !== 'string' || !(await auth.verify(current))) {
      auth.fail();
      return c.json({ error: 'Das bisherige Passwort stimmt nicht.' }, 403);
    }
    await auth.setPassword(checkPassword(password));
    db.removeAllSessions();
    login(c);
    return c.json({ ok: true });
  });

  app.get('/api/data', (c) => {
    const now = new Date();
    return c.json({
      costCenters: db.costCenters(),
      entries: db.entries(),
      targets: db.targets(),
      settings: db.settings(),
      vapidPublicKey: notifier.publicKey,
      devices: db.subscriptions().length,
      reminderLog: db.get<ReminderLog>('reminderLog') ?? null,
      serverTime: now.toTimeString().slice(0, 5),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      passwordFromEnv: !!auth.envPassword,
    } satisfies AppData);
  });

  app.post('/api/entries', async (c) => c.json({ created: db.applyBatch(checkBatch(await body(c))) }));

  /** Für den Knopf in der Erinnerung: bucht den Tag wie den letzten Arbeitstag. */
  app.post('/api/entries/repeat', async (c) => {
    const { day } = await body(c);
    if (!isDay(day) || day > addDays(localDay(new Date()), 1)) throw new InvalidInput('Ungültiges Datum.');
    if (db.entries(day, day).length) return c.json({ error: 'Für diesen Tag gibt es schon Buchungen.' }, 409);
    const s = repeatSuggestion(db.entries(), db.costCenters(), day);
    if (!s) return c.json({ error: 'Es gibt noch keinen Arbeitstag als Vorlage.' }, 409);
    db.applyBatch({ create: s.entries });
    return c.json({ hours: s.entries.reduce((n, e) => n + e.hours, 0) });
  });

  app.post('/api/import', async (c) => {
    const raw = await body(c);
    return c.json(db.import(checkImport(raw), raw.dryRun === true));
  });

  app.post('/api/cost-centers', async (c) => c.json({ id: db.createCostCenter(checkCostCenter(await body(c))) }));
  app.put('/api/cost-centers/:id{[0-9]+}', async (c) => {
    if (!db.updateCostCenter(Number(c.req.param('id')), checkCostCenter(await body(c)))) return c.notFound();
    return c.json({ ok: true });
  });
  app.delete('/api/cost-centers/:id{[0-9]+}', (c) => {
    db.removeCostCenter(Number(c.req.param('id')));
    return c.json({ ok: true });
  });

  app.post('/api/targets', async (c) => {
    db.saveTargets(checkTargets(await body(c)));
    return c.json({ ok: true });
  });
  app.delete('/api/targets/:month/:id{[0-9]+}', (c) => {
    db.removeTarget(c.req.param('month'), Number(c.req.param('id')));
    return c.json({ ok: true });
  });

  app.patch('/api/settings', async (c) => {
    const patch = checkSettings(await body(c));
    db.updateSettings(patch);
    // Neue Uhrzeit: heute darf noch einmal erinnert werden.
    if (patch.reminderTime) db.set('lastReminder', '');
    return c.json({ ok: true });
  });

  app.post('/api/push', async (c) => {
    const sub = await body(c);
    if (!URL.canParse(sub.endpoint) || !sub.endpoint.startsWith('https://') || !sub.keys?.p256dh || !sub.keys?.auth) {
      throw new InvalidInput('Ungültige Anmeldung für Benachrichtigungen');
    }
    db.addSubscription({ endpoint: sub.endpoint, keys: sub.keys } as { endpoint: string });
    return c.json({ ok: true });
  });
  app.post('/api/push/remove', async (c) => {
    db.removeSubscription(String((await body(c)).endpoint));
    return c.json({ ok: true });
  });
  app.post('/api/push/test', async (c) =>
    c.json(await notifier.send({ title: 'Time-Tracker', body: 'Das klappt. So kommt deine Erinnerung an.' })),
  );

  const range = (c: Context) => {
    const [from, to] = [c.req.query('from') ?? '', c.req.query('to') ?? ''];
    if (!isDay(from) || !isDay(to)) throw new InvalidInput('Ungültiger Zeitraum.');
    return { entries: db.entries(from, to), name: `zeiten-${from}-bis-${to}` };
  };
  app.get('/api/export.csv', (c) => {
    const { entries, name } = range(c);
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="${name}.csv"`);
    return c.body(toCsv(entries, db.costCenters()));
  });
  app.get('/api/export.xlsx', async (c) => {
    const { entries, name } = range(c);
    c.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    c.header('Content-Disposition', `attachment; filename="${name}.xlsx"`);
    return c.body(new Uint8Array(await toXlsx(entries, db.costCenters())));
  });

  app.all('/api/*', (c) => c.json({ error: 'Nicht gefunden' }, 404));
  return app;
}
