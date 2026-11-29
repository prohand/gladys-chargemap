import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEVICE_POLL_FREQUENCIES } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import {
  DEVICE_BLUEPRINTS,
  RETRY_DELAY_MS,
  buildDiscoveredDevices,
  createPoller,
  findBlueprintByDevice,
} from '../src/devices/index.js';
import { FEATURE, badge, buildStates } from '../src/devices/badge.js';
import { normalizeConfig } from '../src/config.js';
import { parseSessions, summarizeSessions } from '../src/sessions.js';

const gladys = createFakeGladys();
const config = normalizeConfig({ email: 'me@example.com', password: 'x' });

const SESSIONS = parseSessions([
  {
    id: 1,
    start: new Date(2026, 10, 28, 18, 0).toISOString(),
    end: new Date(2026, 10, 28, 18, 40).toISOString(),
    energy: 20.25,
    cost: 8.1,
    station: 'Ionity Beaune',
  },
  { id: 2, start: new Date(2026, 10, 2, 9).toISOString(), energy: 30, cost: 12.35 },
  { id: 3, start: new Date(2026, 1, 3, 9).toISOString(), energy: 40, cost: 15 },
]);
const NOW = new Date(2026, 10, 29, 12, 0);

const fakeClient = (sessions = SESSIONS) => ({ getSessions: async () => sessions });
const featureId = (key) => `${badge.deviceExternalId(gladys)}:${key}`;

test('every blueprint exposes the required shape', () => {
  for (const bp of DEVICE_BLUEPRINTS) {
    assert.equal(typeof bp.key, 'string', 'key must be a string');
    assert.equal(typeof bp.deviceExternalId, 'function', 'deviceExternalId must be a function');
    assert.equal(typeof bp.buildDevice, 'function', 'buildDevice must be a function');
  }
});

test('Gladys accepts the discovery payload', async () => {
  // The SDK fake checks the payload like the host API does: external_id
  // prefix, known category/type/unit, poll_frequency, the NOT NULL columns
  // of every feature. A refusal is a 400 for the WHOLE list.
  const fresh = createFakeGladys();
  await fresh.publishDiscoveredDevices(buildDiscoveredDevices(fresh, config));
  assert.equal(fresh.fake.discoveredDevices.length, DEVICE_BLUEPRINTS.length);
});

test('every feature carries the columns Gladys needs to create it', () => {
  for (const device of buildDiscoveredDevices(gladys, config)) {
    for (const feature of device.features) {
      const where = `${device.name} / ${feature.name ?? feature.external_id}`;
      assert.ok(typeof feature.name === 'string' && feature.name.length > 0, `${where}: name`);
      assert.ok(Number.isFinite(feature.min), `${where}: min must be a finite number`);
      assert.ok(Number.isFinite(feature.max), `${where}: max must be a finite number`);
      assert.ok(feature.min <= feature.max, `${where}: min must not exceed max`);
      assert.equal(feature.read_only, true, `${where}: the history is read-only`);
      assert.equal(feature.has_feedback, false, `${where}: has_feedback`);
    }
  }
});

test('the badge external ids are stable', () => {
  // Gladys keys the device, its history and the dashboards on them.
  assert.equal(badge.deviceExternalId(gladys), 'ext:test-integration:badge:account');
  const device = badge.buildDevice(gladys, config);
  assert.deepEqual(
    device.features.map((f) => f.external_id.split(':').pop()).sort(),
    Object.values(FEATURE).sort(),
  );
});

test('the badge is polled every minute by Gladys', () => {
  const device = badge.buildDevice(gladys, config);
  assert.equal(device.poll_frequency, DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
  assert.equal(device.should_poll, true, 'the older cores poll only with should_poll');
});

test('findBlueprintByDevice routes an external_id back to its owner', () => {
  assert.equal(
    findBlueprintByDevice(gladys, { external_id: badge.deviceExternalId(gladys) }),
    badge,
  );
  assert.equal(findBlueprintByDevice(gladys, { external_id: 'does-not-exist' }), undefined);
});

test('buildStates publishes the last session and the month and year totals', () => {
  const states = buildStates(gladys, summarizeSessions(SESSIONS, NOW));
  const byKey = Object.fromEntries(
    states.map((s) => [s.device_feature_external_id.split(':').pop(), s.state ?? s.text]),
  );
  assert.deepEqual(byKey, {
    [FEATURE.LAST_ENERGY]: 20.25,
    [FEATURE.LAST_COST]: 8.1,
    [FEATURE.LAST_DURATION]: 40,
    [FEATURE.LAST_STATION]: 'Ionity Beaune',
    [FEATURE.MONTH_ENERGY]: 50.25,
    [FEATURE.MONTH_COST]: 20.45,
    [FEATURE.MONTH_SESSIONS]: 2,
    [FEATURE.YEAR_ENERGY]: 90.25,
    [FEATURE.YEAR_COST]: 35.45,
    [FEATURE.YEAR_SESSIONS]: 3,
  });
});

test('buildStates leaves the last-session values out of an empty history', () => {
  const states = buildStates(gladys, summarizeSessions([], NOW));
  assert.equal(states.length, 6);
  assert.ok(states.every((s) => s.state === 0));
});

test('onPoll publishes the states, then only what changed', async () => {
  const fresh = createFakeGladys();
  await badge.onPoll(fresh, { client: fakeClient(), config, now: NOW });
  assert.equal(fresh.fake.lastState(featureId(FEATURE.MONTH_COST)), 20.45);
  assert.equal(fresh.fake.lastState(featureId(FEATURE.LAST_ENERGY)), 20.25);
  const published = fresh.fake.states.length;

  await badge.onPoll(fresh, { client: fakeClient(), config, now: NOW });
  assert.equal(fresh.fake.states.length, published, 'nothing changed, nothing sent');
});

test('the poller reads at the refresh interval of the config', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const fresh = createFakeGladys();
  const pollDevice = createPoller();
  const device = { external_id: badge.deviceExternalId(fresh) };
  const hourly = { client: fakeClient(), config: normalizeConfig({ poll_frequency: 3600 }) };

  assert.equal(await pollDevice(fresh, device, hourly), true, 'the first poll reads');
  t.mock.timers.tick(59 * DEVICE_POLL_FREQUENCIES.EVERY_MINUTES - 50);
  assert.equal(await pollDevice(fresh, device, hourly), false, 'skipped before the hour');
  t.mock.timers.tick(DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
  assert.equal(await pollDevice(fresh, device, hourly), true, 'read again at the hour');

  pollDevice.reset();
  assert.equal(await pollDevice(fresh, device, hourly), true, 'reset reads at once');
});

test('the poller retries a failed read after the retry delay', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const fresh = createFakeGladys();
  const pollDevice = createPoller();
  const device = { external_id: badge.deviceExternalId(fresh) };
  const failing = {
    client: {
      getSessions: async () => {
        throw new Error('network down');
      },
    },
    config,
  };
  await assert.rejects(pollDevice(fresh, device, failing), /network down/);
  t.mock.timers.tick(DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
  assert.equal(await pollDevice(fresh, device, failing), false, 'not retried every minute');
  t.mock.timers.tick(RETRY_DELAY_MS);
  assert.equal(
    await pollDevice(fresh, device, { client: fakeClient(), config }),
    true,
    'retried after the delay',
  );
});

test('the poller ignores an unknown device', async () => {
  const pollDevice = createPoller();
  const context = { client: fakeClient(), config };
  assert.equal(await pollDevice(gladys, { external_id: 'does-not-exist' }, context), false);
});
