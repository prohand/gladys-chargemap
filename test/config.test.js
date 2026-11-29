import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeConfig,
  hasCredentials,
  DEFAULT_CONFIG,
  MIN_POLL_FREQUENCY,
  MAX_POLL_FREQUENCY,
} from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  assert.deepEqual(normalizeConfig(), DEFAULT_CONFIG);
});

test('normalizeConfig keeps user values and trims the e-mail', () => {
  const config = normalizeConfig({ email: '  me@example.com ', password: ' secret ' });
  assert.equal(config.email, 'me@example.com');
  assert.equal(config.password, ' secret ', 'a password is used exactly as typed');
});

test('normalizeConfig coerces a numeric string coming from a form', () => {
  const config = normalizeConfig({ poll_frequency: '1800' });
  assert.equal(config.poll_frequency, 1800);
});

test('normalizeConfig keeps the refresh interval within its bounds', () => {
  assert.equal(normalizeConfig({ poll_frequency: 60 }).poll_frequency, MIN_POLL_FREQUENCY);
  assert.equal(normalizeConfig({ poll_frequency: 1e9 }).poll_frequency, MAX_POLL_FREQUENCY);
  assert.equal(
    normalizeConfig({ poll_frequency: 'often' }).poll_frequency,
    DEFAULT_CONFIG.poll_frequency,
  );
});

test('hasCredentials needs both the e-mail and the password', () => {
  assert.equal(hasCredentials(normalizeConfig()), false);
  assert.equal(hasCredentials(normalizeConfig({ email: 'me@example.com' })), false);
  assert.equal(hasCredentials(normalizeConfig({ email: 'me@example.com', password: 'x' })), true);
});
