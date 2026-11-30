// -----------------------------------------------------------------------------
// Scene triggers (manifest `scene_triggers`): what HAPPENS in the Chargemap
// account, detected by comparing two reads of the charge history.
//
// Pure functions, no network: src/app.js feeds the watcher each history read
// by the polls, and fires the events it returns with publishSceneEvent.
// -----------------------------------------------------------------------------

// Trigger keys: part of the users' scenes, never rename one.
export const SCENE_TRIGGERS = {
  NEW_SESSION: 'new_session',
  MONTHLY_SPENDING_REACHED: 'monthly_spending_reached',
  CONNECTION_LOST: 'connection_lost',
  CONNECTION_RESTORED: 'connection_restored',
};

// Spending levels of the month offered by the "monthly spending reached"
// trigger, in euros (the options of its `threshold` field). The core matches
// event fields by value: the integration fires one event per level crossed,
// the scene author picks the level.
export const SPENDING_THRESHOLDS = [10, 25, 50, 75, 100, 150, 200, 300, 500];

// Reasons of a lost connection (the options of the `reason` field).
export const CONNECTION_LOST_REASONS = {
  AUTH_REFUSED: 'auth_refused',
  UNREACHABLE: 'unreachable',
};

// A read listing many sessions never seen before is not a burst of charges:
// Chargemap changed its ids or the account changed. Announce the newest ones
// only, rather than flooding the scenes.
export const MAX_NEW_SESSIONS_PER_READ = 5;

const monthKey = (date) => `${date.getFullYear()}-${date.getMonth() + 1}`;

/** The `data` of a `new_session` event (flat, scalars only). */
export function newSessionData(session, summary) {
  return {
    station: session.station,
    energy_kwh: session.energyKwh,
    cost: session.cost,
    duration_minutes: session.durationMinutes,
    started_at: session.startedAt.toISOString(),
    month_cost: summary.month.cost,
    month_sessions: summary.month.count,
  };
}

/**
 * Create the history watcher: `update(sessions, summary, now)` resolves the
 * scene events since the previous read, as `[{ key, data }]`.
 *
 * The first read only sets the baseline: what the history held before the
 * integration started was announced by no one, and announcing it at every
 * restart would start the scenes again.
 */
export function createHistoryWatcher() {
  let knownIds = null;
  let month = null;
  let reached = new Set();

  return function update(sessions, summary, now = new Date()) {
    const events = [];
    const past = sessions.filter((s) => s.startedAt <= now);
    const currentMonth = monthKey(now);
    const crossed = SPENDING_THRESHOLDS.filter((t) => summary.month.cost >= t);

    if (knownIds === null) {
      knownIds = new Set(past.map((s) => s.id));
      month = currentMonth;
      reached = new Set(crossed);
      return events;
    }

    const fresh = past
      .filter((s) => !knownIds.has(s.id))
      .sort((a, b) => a.startedAt - b.startedAt)
      .slice(-MAX_NEW_SESSIONS_PER_READ);
    for (const session of fresh) {
      events.push({ key: SCENE_TRIGGERS.NEW_SESSION, data: newSessionData(session, summary) });
    }
    // Only the sessions of this read: the history Chargemap hands over is
    // bounded, the set stays as small as it is.
    knownIds = new Set(past.map((s) => s.id));

    if (month !== currentMonth) {
      month = currentMonth;
      reached = new Set();
    }
    for (const threshold of crossed) {
      if (!reached.has(threshold)) {
        reached.add(threshold);
        events.push({
          key: SCENE_TRIGGERS.MONTHLY_SPENDING_REACHED,
          data: {
            // A string, like the option values of the `threshold` select.
            threshold: String(threshold),
            month_cost: summary.month.cost,
            month_energy_kwh: summary.month.energyKwh,
            month_sessions: summary.month.count,
          },
        });
      }
    }
    return events;
  };
}
