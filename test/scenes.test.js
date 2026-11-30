// Scene triggers, scene actions and the dashboard widget, against the SDK's
// fake Gladys and a fake Chargemap client: no network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { registerHandlers } from '../src/app.js';
import { ChargemapApiError, ChargemapAuthError } from '../src/chargemap.js';
import { badge } from '../src/devices/badge.js';
import { MAX_NEW_SESSIONS_PER_READ, SCENE_TRIGGERS, createHistoryWatcher } from '../src/events.js';
import { parseSessions, summarizeSessions } from '../src/sessions.js';
import { SCENE_ACTIONS, refreshOutputs } from '../src/scenes.js';
import { CONNECTION_STATES, WIDGETS, WIDGET_ACTIONS, buildBadgeWidget } from '../src/widgets.js';

const CREDENTIALS = { email: 'me@example.com', password: 'secret' };
const NOW = new Date(2026, 10, 29, 12, 0);

const session = (id, daysAgo, { energy = 20, cost = 10, station = 'Ionity Beaune' } = {}) => ({
  id,
  start: new Date(Date.now() - daysAgo * 86400000 - 60000).toISOString(),
  energy,
  cost,
  station,
});

// A fake Chargemap account whose history and failures the test changes
// between two reads.
function setup({ config = CREDENTIALS } = {}) {
  const account = { raw: [], loginError: null, sessionsError: null };
  const createClient = () => ({
    async login() {
      if (account.loginError) throw account.loginError;
    },
    async getSessions() {
      if (account.sessionsError) throw account.sessionsError;
      return parseSessions(account.raw);
    },
  });
  const gladys = createFakeGladys({ config });
  registerHandlers(gladys, { createClient });
  const device = { external_id: badge.deviceExternalId(gladys) };
  // Each poll reads: the refresh interval is skipped by the poller reset of
  // a manual read, here by a fresh poll after a mocked hour.
  const poll = () => gladys.fake.poll(device);
  return { gladys, account, poll };
}

const eventsOf = (gladys, key) => gladys.fake.sceneEvents.filter((e) => e.key === key);

// --- The history watcher (pure) ----------------------------------------------

test('the first read sets the baseline and fires nothing', () => {
  const watch = createHistoryWatcher();
  const sessions = parseSessions([{ id: 1, start: '2026-11-20T10:00:00', cost: 80 }]);
  assert.deepEqual(watch(sessions, summarizeSessions(sessions, NOW), NOW), []);
});

test('a session missing from the previous read fires new_session', () => {
  const watch = createHistoryWatcher();
  const before = parseSessions([{ id: 1, start: '2026-11-20T10:00:00', cost: 5 }]);
  watch(before, summarizeSessions(before, NOW), NOW);
  const after = parseSessions([
    { id: 1, start: '2026-11-20T10:00:00', cost: 5 },
    {
      id: 2,
      start: '2026-11-28T18:00:00',
      end: '2026-11-28T18:45:00',
      energy: 32.5,
      cost: 4,
      station: 'Tesla Dijon',
    },
  ]);
  const events = watch(after, summarizeSessions(after, NOW), NOW);
  assert.deepEqual(events, [
    {
      key: SCENE_TRIGGERS.NEW_SESSION,
      data: {
        station: 'Tesla Dijon',
        energy_kwh: 32.5,
        cost: 4,
        duration_minutes: 45,
        started_at: new Date('2026-11-28T18:00:00').toISOString(),
        month_cost: 9,
        month_sessions: 2,
      },
    },
  ]);
  assert.deepEqual(watch(after, summarizeSessions(after, NOW), NOW), [], 'announced once');
});

test('a burst of unknown sessions only announces the newest ones', () => {
  const watch = createHistoryWatcher();
  watch([], summarizeSessions([], NOW), NOW);
  const many = parseSessions(
    Array.from({ length: 12 }, (_, i) => ({ id: i, start: `2026-01-${10 + i}T10:00:00` })),
  );
  const events = watch(many, summarizeSessions(many, NOW), NOW);
  assert.equal(events.length, MAX_NEW_SESSIONS_PER_READ);
  assert.equal(events.at(-1).data.started_at, new Date('2026-01-21T10:00:00').toISOString());
});

test('each spending level of the month fires once, again the next month', () => {
  const watch = createHistoryWatcher();
  const read = (raw, now) => {
    const sessions = parseSessions(raw);
    return watch(sessions, summarizeSessions(sessions, now), now)
      .filter((e) => e.key === SCENE_TRIGGERS.MONTHLY_SPENDING_REACHED)
      .map((e) => e.data.threshold);
  };
  const first = [{ id: 1, start: '2026-11-02T10:00:00', cost: 20 }];
  assert.deepEqual(read(first, NOW), [], 'baseline: 10 € already reached');
  const second = [...first, { id: 2, start: '2026-11-20T10:00:00', cost: 40 }];
  assert.deepEqual(read(second, NOW), ['25', '50']);
  assert.deepEqual(read(second, NOW), [], 'once per month');
  const december = new Date(2026, 11, 3, 12, 0);
  const third = [...second, { id: 3, start: '2026-12-02T10:00:00', cost: 12 }];
  assert.deepEqual(read(third, december), ['10'], 'a new month starts from zero');
});

// --- Scene triggers through the app ------------------------------------------

test('a poll that finds a new session fires new_session', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { gladys, account, poll } = setup();
  account.raw = [session(1, 3)];
  await gladys.connect();
  await poll();
  assert.equal(gladys.fake.sceneEvents.length, 0, 'the first read is the baseline');

  account.raw = [session(1, 3), session(2, 0, { energy: 12.5, cost: 6 })];
  t.mock.timers.tick(3600 * 1000);
  await poll();
  const [event] = eventsOf(gladys, SCENE_TRIGGERS.NEW_SESSION);
  assert.equal(event.data.energy_kwh, 12.5);
  assert.equal(event.data.cost, 6);
  assert.equal(event.data.station, 'Ionity Beaune');
});

test('a manual refresh fires no event, the next poll does', async () => {
  const { gladys, account, poll } = setup();
  await gladys.connect();
  await poll();
  account.raw = [session(1, 0)];
  const ack = await gladys.fake.sceneAction(SCENE_ACTIONS.REFRESH_HISTORY, {});
  assert.equal(ack.success, true);
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.NEW_SESSION).length, 0, 'no event from an action');
  await poll();
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.NEW_SESSION).length, 1, 'the poll announces it');
  await poll();
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.NEW_SESSION).length, 1);
});

test('connection_lost and connection_restored fire on the transitions only', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { gladys, account, poll } = setup();
  await gladys.connect();
  await poll();
  assert.equal(gladys.fake.sceneEvents.length, 0);

  account.sessionsError = new ChargemapApiError('HTTP 503', 503);
  t.mock.timers.tick(3600 * 1000);
  await poll();
  t.mock.timers.tick(3600 * 1000);
  await poll();
  assert.deepEqual(eventsOf(gladys, SCENE_TRIGGERS.CONNECTION_LOST), [
    { key: SCENE_TRIGGERS.CONNECTION_LOST, data: { reason: 'unreachable' } },
  ]);

  account.sessionsError = null;
  t.mock.timers.tick(3600 * 1000);
  await poll();
  assert.deepEqual(eventsOf(gladys, SCENE_TRIGGERS.CONNECTION_RESTORED), [
    { key: SCENE_TRIGGERS.CONNECTION_RESTORED, data: { offline_minutes: 120 } },
  ]);
});

test('a refused sign-in at start fires connection_lost with its reason', async () => {
  const { gladys, account } = setup();
  account.loginError = new ChargemapAuthError('refused');
  await gladys.connect();
  assert.deepEqual(eventsOf(gladys, SCENE_TRIGGERS.CONNECTION_LOST), [
    { key: SCENE_TRIGGERS.CONNECTION_LOST, data: { reason: 'auth_refused' } },
  ]);
});

test('a poll skipped during the retry delay restores nothing', async () => {
  const { gladys, account, poll } = setup();
  await gladys.connect();
  await poll();
  account.sessionsError = new ChargemapApiError('HTTP 503', 503);
  // A manual read made the next poll due at once.
  account.sessionsError = null;
  await gladys.fake.sceneAction(SCENE_ACTIONS.REFRESH_HISTORY, {});
  account.sessionsError = new ChargemapApiError('HTTP 503', 503);
  await poll();
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.CONNECTION_LOST).length, 1);

  // One minute later: inside the retry delay, no read.
  account.sessionsError = null;
  await poll();
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.CONNECTION_RESTORED).length, 0);
});

test('a connection change found by an action is announced by the next poll only', async () => {
  const { gladys, account, poll } = setup();
  await gladys.connect();
  await poll();

  account.sessionsError = new ChargemapApiError('HTTP 503', 503);
  const failed = await gladys.fake.sceneAction(SCENE_ACTIONS.REFRESH_HISTORY, {});
  assert.equal(failed.success, false);
  assert.equal(
    eventsOf(gladys, SCENE_TRIGGERS.CONNECTION_LOST).length,
    0,
    'no event from an action',
  );
  await poll();
  assert.equal(eventsOf(gladys, SCENE_TRIGGERS.CONNECTION_LOST).length, 1, 'the poll announces it');

  account.sessionsError = null;
  const ok = await gladys.fake.sceneAction(SCENE_ACTIONS.REFRESH_HISTORY, {});
  assert.equal(ok.success, true);
  assert.equal(
    eventsOf(gladys, SCENE_TRIGGERS.CONNECTION_RESTORED).length,
    0,
    'no event from an action',
  );
  await poll();
  assert.equal(
    eventsOf(gladys, SCENE_TRIGGERS.CONNECTION_RESTORED).length,
    1,
    'the poll announces it',
  );
});

test('a sign-in refused during an action is announced although the polls stop', async () => {
  const { gladys, account, poll } = setup();
  await gladys.connect();
  await poll();
  account.loginError = new ChargemapAuthError('refused');
  account.sessionsError = new ChargemapAuthError('refused');
  const failed = await gladys.fake.sceneAction(SCENE_ACTIONS.REFRESH_HISTORY, {});
  assert.equal(failed.success, false);
  assert.equal(gladys.fake.sceneEvents.length, 0);
  await poll();
  assert.deepEqual(eventsOf(gladys, SCENE_TRIGGERS.CONNECTION_LOST), [
    { key: SCENE_TRIGGERS.CONNECTION_LOST, data: { reason: 'auth_refused' } },
  ]);
});

test('missing credentials are no lost connection', async () => {
  const { gladys } = setup({ config: {} });
  await gladys.connect();
  assert.equal(gladys.fake.sceneEvents.length, 0);
});

// --- Scene action ------------------------------------------------------------

test('refresh_history resolves the totals of the period and the last session', async (t) => {
  // A fixed day: "0 and 1 day ago" stay in the same month.
  t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
  const { gladys, account } = setup();
  account.raw = [session(1, 0, { energy: 30, cost: 12.5, station: 'Lidl Metz' })];
  await gladys.connect();
  const ack = await gladys.fake.sceneAction(SCENE_ACTIONS.REFRESH_HISTORY, { period: 'year' });
  assert.equal(ack.success, true);
  const { outputs } = ack.data;
  assert.equal(outputs.sessions, 1);
  assert.equal(outputs.energy_kwh, 30);
  assert.equal(outputs.cost, 12.5);
  assert.equal(outputs.last_session_station, 'Lidl Metz');
  assert.equal(outputs.last_session_cost, 12.5);
  assert.match(outputs.last_session_started_at, /^\d{4}-\d{2}-\d{2}T/);
});

test('refresh_history fails the action without an account or on an error', async () => {
  const empty = setup({ config: {} });
  await empty.gladys.connect();
  const missing = await empty.gladys.fake.sceneAction(SCENE_ACTIONS.REFRESH_HISTORY, {});
  assert.equal(missing.success, false);
  assert.match(missing.error, /not configured/);

  const down = setup();
  await down.gladys.connect();
  down.account.sessionsError = new ChargemapApiError('HTTP 503', 503);
  const failed = await down.gladys.fake.sceneAction(SCENE_ACTIONS.REFRESH_HISTORY, {});
  assert.equal(failed.success, false);
  assert.match(failed.error, /503/);
});

test('refreshOutputs of an empty history', () => {
  assert.deepEqual(refreshOutputs(summarizeSessions([], NOW), 'month'), {
    sessions: 0,
    energy_kwh: 0,
    cost: 0,
    last_session_started_at: null,
    last_session_station: null,
    last_session_energy_kwh: null,
    last_session_cost: null,
  });
});

// --- Widget --------------------------------------------------------------------

test('the widget shows the totals, the last session and the buttons', async (t) => {
  // A fixed day: "0 and 1 day ago" stay in the same month.
  t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
  const { gladys, account, poll } = setup();
  account.raw = [session(1, 0, { energy: 42.25, cost: 18 }), session(2, 1, { cost: 2 })];
  await gladys.connect();
  await poll();
  assert.ok(gladys.fake.widgetRefreshes.includes(WIDGETS.BADGE), 'a read nudges the widget');

  const ack = await gladys.fake.widgetGet(WIDGETS.BADGE, { language: 'fr' });
  assert.equal(ack.success, true);
  const { content } = ack.data;
  assert.deepEqual(validateWidgetContent(content), []);
  const tiles = content.components.filter((c) => c.type === 'value');
  assert.deepEqual(
    tiles.map((c) => [c.label, c.value]),
    [
      ['Dépenses du mois', '20,00'],
      ['Énergie du mois', '62,25'],
      ['Sessions du mois', 2],
    ],
  );
  const status = content.components.find((c) => c.type === 'status');
  assert.deepEqual(status.items[0], { label: 'Connexion', value: 'Connecté', color: 'success' });
  assert.ok(status.items.some((i) => i.label === 'Borne' && i.value === 'Ionity Beaune'));
  const buttons = content.components.filter((c) => c.type === 'button');
  assert.deepEqual(
    buttons.map((b) => b.label),
    ['Rafraîchir', 'Mes recharges'],
  );
});

test('the widget speaks the four languages and follows the period setting', () => {
  const sessions = parseSessions([{ id: 1, start: '2026-03-02T10:00:00', energy: 10, cost: 4 }]);
  const read = { summary: summarizeSessions(sessions, NOW), readAt: NOW };
  const labels = {};
  for (const language of ['en', 'fr', 'de', 'es', 'it']) {
    const content = buildBadgeWidget({
      read,
      connection: CONNECTION_STATES.CONNECTED,
      configured: true,
      settings: { period: 'year' },
      language,
    });
    assert.deepEqual(validateWidgetContent(content), [], language);
    labels[language] = content.components[0].label;
    assert.equal(content.components[0].value.replace(',', '.'), '4.00');
  }
  assert.deepEqual(labels, {
    en: 'Spending this year',
    fr: 'Dépenses de l’année',
    de: 'Ausgaben im Jahr',
    es: 'Gasto del año',
    it: 'Spending this year',
  });
});

test('the widget before any read, and without an account', () => {
  const notRead = buildBadgeWidget({
    read: null,
    connection: CONNECTION_STATES.UNKNOWN,
    configured: true,
    language: 'de',
  });
  assert.deepEqual(validateWidgetContent(notRead), []);
  assert.equal(notRead.components[0].text, 'Verlauf noch nicht gelesen');

  const empty = buildBadgeWidget({
    read: null,
    connection: CONNECTION_STATES.MISSING_CREDENTIALS,
    configured: false,
    language: 'es',
  });
  const buttons = empty.components.filter((c) => c.type === 'button');
  assert.equal(buttons.length, 1, 'no refresh button without an account');
  assert.equal(empty.components.find((c) => c.type === 'status').items[0].value, 'Sin configurar');
});

test('the widget refresh button reads the history and answers a toast', async (t) => {
  // A fixed day: "0 and 1 day ago" stay in the same month.
  t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
  const { gladys, account } = setup();
  account.raw = [session(1, 0, { energy: 7.5, cost: 3 })];
  await gladys.connect();
  const ack = await gladys.fake.widgetAction(WIDGETS.BADGE, WIDGET_ACTIONS.REFRESH, {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.de, /1 Ladevorgänge, 7,5 kWh, 3,00 €/);
  assert.match(ack.data.message.es, /1 sesiones, 7,5 kWh, 3,00 €/);

  account.sessionsError = new ChargemapAuthError('refused');
  const refused = await gladys.fake.widgetAction(WIDGETS.BADGE, WIDGET_ACTIONS.REFRESH, {});
  assert.match(refused.data.message.en, /refused/);
});
