// The handlers of src/app.js against the SDK's fake Gladys and a fake
// Chargemap client: the whole lifecycle, no network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers, describeSummary } from '../src/app.js';
import { ChargemapApiError, ChargemapAuthError } from '../src/chargemap.js';
import { FEATURE, badge } from '../src/devices/badge.js';
import { summarizeSessions, parseSessions } from '../src/sessions.js';

const CREDENTIALS = { email: 'me@example.com', password: 'secret' };

function setup({ config = CREDENTIALS, sessions = [], loginError, sessionsError } = {}) {
  const created = [];
  const createClient = (options) => {
    const client = {
      options,
      logins: 0,
      reads: 0,
      async login() {
        client.logins += 1;
        if (loginError) throw loginError;
      },
      async getSessions() {
        client.reads += 1;
        if (sessionsError) throw sessionsError;
        return sessions;
      },
    };
    created.push(client);
    return client;
  };
  const gladys = createFakeGladys({ config });
  registerHandlers(gladys, { createClient });
  return { gladys, created };
}

const badgeDevice = (gladys) => ({ external_id: badge.deviceExternalId(gladys) });

test('without credentials: no device, a status asking for them', async () => {
  const { gladys, created } = setup({ config: {} });
  await gladys.connect();
  assert.deepEqual(gladys.fake.discoveredDevices, []);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.en, /e-mail and password/);
  assert.equal(created.length, 0);
});

test('with valid credentials: the badge is published and the status is connected', async () => {
  const { gladys, created } = setup();
  await gladys.connect();
  assert.equal(gladys.fake.discoveredDevices.length, 1);
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.deepEqual(created[0].options, CREDENTIALS);
  assert.equal(created[0].logins, 1);
});

test('a refused sign-in stops the polling until the credentials change', async () => {
  const { gladys, created } = setup({ loginError: new ChargemapAuthError('refused') });
  await gladys.connect();
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.fr, /refusé/);

  assert.deepEqual(await gladys.fake.poll(badgeDevice(gladys)), { success: true });
  assert.equal(created[0].reads, 0, 'a wrong password is not retried by the polls');

  await gladys.fake.configUpdated({ ...CREDENTIALS, password: 'new one' });
  assert.equal(created.length, 2, 'new credentials, new client');
  assert.equal(created[1].options.password, 'new one');
});

test('a poll publishes the badge states', async () => {
  const sessions = parseSessions([{ id: 1, start: new Date().toISOString(), energy: 12, cost: 5 }]);
  const { gladys } = setup({ sessions });
  await gladys.connect();
  assert.deepEqual(await gladys.fake.poll(badgeDevice(gladys)), { success: true });
  const id = `${badge.deviceExternalId(gladys)}:${FEATURE.MONTH_COST}`;
  assert.equal(gladys.fake.lastState(id), 5);
});

test('Chargemap down during a poll: the status says so, the poll does not crash', async () => {
  const { gladys } = setup({ sessionsError: new ChargemapApiError('HTTP 503', 503) });
  await gladys.connect();
  assert.deepEqual(await gladys.fake.poll(badgeDevice(gladys)), { success: true });
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.en, /unreachable/);
});

test('the test action reads the history and describes it', async () => {
  const sessions = parseSessions([
    { id: 1, start: new Date().toISOString(), energy: 7.5, cost: 3 },
  ]);
  const { gladys } = setup({ sessions });
  await gladys.connect();
  const ack = await gladys.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.en, /1 sessions, 7.5 kWh, 3.00 €/);
  assert.match(ack.data.message.fr, /1 sessions, 7,5 kWh, 3,00 €/);
});

test('the test action explains a refused sign-in or missing credentials', async () => {
  const refused = setup({ sessionsError: new ChargemapAuthError('refused') });
  await refused.gladys.connect();
  const ack = await refused.gladys.fake.action('test_connection', {});
  assert.match(ack.data.message.en, /refused/);

  const empty = setup({ config: {} });
  await empty.gladys.connect();
  const missing = await empty.gladys.fake.action('test_connection', {});
  assert.match(missing.data.message.en, /e-mail and password/);
});

test('the test action surfaces any other failure as an error', async () => {
  const { gladys } = setup({ sessionsError: new ChargemapApiError('HTTP 503', 503) });
  await gladys.connect();
  const ack = await gladys.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error, /503/);
});

test('a scan publishes the badge only when the account is configured', async () => {
  const { gladys } = setup();
  await gladys.connect();
  await gladys.fake.scanRequest();
  assert.equal(gladys.fake.discoveredDevices.length, 1);
});

test('describeSummary of an empty history', () => {
  const message = describeSummary(summarizeSessions([]));
  assert.match(message.en, /no charging session/);
  assert.ok(message.fr);
});
