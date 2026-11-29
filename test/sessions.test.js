import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSession,
  parseSessions,
  summarizeSessions,
  toDate,
  toNumber,
} from '../src/sessions.js';

test('toNumber reads numbers, French amounts and amount objects', () => {
  assert.equal(toNumber(12.5), 12.5);
  assert.equal(toNumber('12,34 €'), 12.34);
  assert.equal(toNumber('1 234.5'), 1234.5);
  assert.equal(toNumber({ amount: '3.20', currency: 'EUR' }), 3.2);
  assert.equal(toNumber(''), null);
  assert.equal(toNumber('n/a'), null);
  assert.equal(toNumber(Number.NaN), null);
  assert.equal(toNumber(undefined), null);
});

test('toDate reads ISO strings, French dates and epoch timestamps', () => {
  assert.equal(toDate('2026-11-20T18:05:00Z').toISOString(), '2026-11-20T18:05:00.000Z');
  const fr = toDate('20/11/2026 18:05');
  assert.deepEqual(
    [fr.getFullYear(), fr.getMonth(), fr.getDate(), fr.getHours(), fr.getMinutes()],
    [2026, 10, 20, 18, 5],
  );
  assert.equal(toDate(1795000000).getTime(), 1795000000 * 1000, 'epoch seconds');
  assert.equal(toDate(1795000000000).getTime(), 1795000000000, 'epoch milliseconds');
  assert.equal(toDate('not a date'), null);
  assert.equal(toDate(null), null);
});

test('normalizeSession maps the usual field names', () => {
  const session = normalizeSession({
    id: 42,
    start_date: '2026-11-20T18:00:00Z',
    end_date: '2026-11-20T18:45:00Z',
    energy: '21,5',
    total_amount: { amount: 9.8, currency: 'eur' },
    pool: { name: 'Ionity Aire de Beaune' },
  });
  assert.deepEqual(session, {
    id: '42',
    startedAt: new Date('2026-11-20T18:00:00Z'),
    endedAt: new Date('2026-11-20T18:45:00Z'),
    energyKwh: 21.5,
    cost: 9.8,
    currency: 'EUR',
    durationMinutes: 45,
    station: 'Ionity Aire de Beaune',
  });
});

test('normalizeSession converts Wh and a duration in seconds', () => {
  const session = normalizeSession({
    startedAt: '2026-11-20T18:00:00Z',
    energy_wh: 7400,
    duration: 3600,
  });
  assert.equal(session.energyKwh, 7.4);
  assert.equal(session.durationMinutes, 60);
  assert.equal(session.cost, null, 'a free session has no cost');
  assert.equal(session.station, null);
  assert.equal(session.id, '2026-11-20T18:00:00.000Z', 'the start date stands in for an id');
});

test('normalizeSession skips an entry it cannot date', () => {
  assert.equal(normalizeSession({ id: 1, energy: 10 }), null);
  assert.equal(normalizeSession(null), null);
  assert.equal(normalizeSession('session'), null);
});

test('parseSessions unwraps the list, drops duplicates and sorts newest first', () => {
  const sessions = parseSessions({
    total: 3,
    charges: [
      { id: 'a', start: '2026-11-01T10:00:00Z' },
      { id: 'b', start: '2026-11-15T10:00:00Z' },
      { id: 'a', start: '2026-11-01T10:00:00Z' },
      { id: 'c' },
    ],
  });
  assert.deepEqual(
    sessions.map((s) => s.id),
    ['b', 'a'],
  );
  assert.deepEqual(parseSessions([{ id: 'x', date: '2026-01-02T00:00:00Z' }]).length, 1);
  assert.deepEqual(parseSessions({ unexpected: true }), []);
  assert.deepEqual(parseSessions('<html>'), []);
});

test('summarizeSessions totals the current month and year', () => {
  const now = new Date(2026, 10, 29, 12, 0); // 29 November 2026, local time
  const sessions = parseSessions([
    { id: 1, start: new Date(2026, 10, 28, 18).toISOString(), energy: 20.25, cost: 8.1 },
    { id: 2, start: new Date(2026, 10, 2, 9).toISOString(), energy: 30, cost: 12.35 },
    { id: 3, start: new Date(2026, 9, 31, 23).toISOString(), energy: 40, cost: 15 },
    { id: 4, start: new Date(2025, 11, 31, 20).toISOString(), energy: 50, cost: 20 },
    { id: 5, start: new Date(2026, 11, 1, 8).toISOString(), energy: 60, cost: 30 },
  ]);
  const summary = summarizeSessions(sessions, now);
  assert.equal(summary.last.id, '1', 'a session dated in the future is not the last one');
  assert.deepEqual(summary.month, { count: 2, energyKwh: 50.25, cost: 20.45 });
  assert.deepEqual(summary.year, { count: 3, energyKwh: 90.25, cost: 35.45 });
});

test('summarizeSessions of an empty history', () => {
  assert.deepEqual(summarizeSessions([], new Date(2026, 10, 29)), {
    last: null,
    month: { count: 0, energyKwh: 0, cost: 0 },
    year: { count: 0, energyKwh: 0, cost: 0 },
  });
});
