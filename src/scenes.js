// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`): the commands a scene can run.
//
// Chargemap is read-only for a driver: the one command is "read the history
// now", whose outputs hand the totals and the last session over to the
// following actions of the scene. The handler itself is registered in
// src/app.js, which holds the Chargemap client.
// -----------------------------------------------------------------------------

// Action keys: part of the users' scenes, never rename one.
export const SCENE_ACTIONS = {
  REFRESH_HISTORY: 'refresh_history',
};

// Periods of the totals (`period` field of the action, `period` setting of
// the widget).
export const PERIODS = { MONTH: 'month', YEAR: 'year' };

/** A known period, the month for anything else (field left empty). */
export function normalizePeriod(period) {
  return period === PERIODS.YEAR ? PERIODS.YEAR : PERIODS.MONTH;
}

/**
 * The outputs of the `refresh_history` action for a summary (see
 * summarizeSessions): scalars only, `null` for a value the history lacks.
 */
export function refreshOutputs(summary, period) {
  const totals = summary[normalizePeriod(period)];
  const { last } = summary;
  return {
    sessions: totals.count,
    energy_kwh: totals.energyKwh,
    cost: totals.cost,
    last_session_started_at: last ? last.startedAt.toISOString() : null,
    last_session_station: last?.station ?? null,
    last_session_energy_kwh: last?.energyKwh ?? null,
    last_session_cost: last?.cost ?? null,
  };
}
