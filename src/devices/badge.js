// -----------------------------------------------------------------------------
// Device type: CHARGEMAP BADGE (the account and its charge history).
//
// One device per integration: the last charging session (energy, cost,
// duration, station) and the spending of the current month and year, read
// from the Chargemap charge history at the refresh interval of the config.
// -----------------------------------------------------------------------------

import {
  createLogger,
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import { summarizeSessions } from '../sessions.js';

const DEVICE_TYPE = 'badge';

const logger = createLogger({ name: DEVICE_TYPE });

// The integration holds ONE Chargemap account (the e-mail of the config):
// the badge device stands for "my Chargemap account", whichever e-mail it
// signs in with. Chargemap hands no account id over to the sign-in flow, and
// the e-mail is a value the user may change: keying the device on it would
// orphan the device and its history at the first change.
const PLATFORM_DEVICE_ID = 'account';

// Feature keys: part of the external ids, never rename one.
export const FEATURE = {
  LAST_ENERGY: 'last-session-energy',
  LAST_COST: 'last-session-cost',
  LAST_DURATION: 'last-session-duration',
  LAST_STATION: 'last-session-station',
  MONTH_ENERGY: 'month-energy',
  MONTH_COST: 'month-cost',
  MONTH_SESSIONS: 'month-sessions',
  YEAR_ENERGY: 'year-energy',
  YEAR_COST: 'year-cost',
  YEAR_SESSIONS: 'year-sessions',
};

// Re-send unchanged values twice a day, so the dashboard does not show them
// as stale between two charges.
const HEARTBEAT_MS = 12 * 60 * 60 * 1000;

function sensor(ids, key, name, { category, type, unit, min, max }) {
  return {
    name,
    external_id: ids.feature(key),
    category,
    type,
    ...(unit ? { unit } : {}),
    min,
    max,
    read_only: true,
    has_feedback: false,
    keep_history: true,
  };
}

const ENERGY = {
  category: DEVICE_FEATURE_CATEGORIES.ELECTRICAL_VEHICLE_CHARGE,
  type: DEVICE_FEATURE_TYPES.ELECTRICAL_VEHICLE_CHARGE.CHARGE_ENERGY_ADDED_TOTAL,
  unit: DEVICE_FEATURE_UNITS.KILOWATT_HOUR,
  min: 0,
  max: 1000000,
};
const COST = {
  category: DEVICE_FEATURE_CATEGORIES.CURRENCY,
  type: DEVICE_FEATURE_TYPES.CURRENCY.DECIMAL,
  unit: DEVICE_FEATURE_UNITS.EURO,
  min: 0,
  max: 1000000,
};
const COUNT = {
  category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
  type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
  min: 0,
  max: 100000,
};

/**
 * The states of the badge device for a summary (see summarizeSessions).
 * The last-session values are left out while the history is empty.
 */
export function buildStates(gladys, summary) {
  const ids = gladys.externalIds(DEVICE_TYPE, PLATFORM_DEVICE_ID);
  const state = (key, value) => ({ device_feature_external_id: ids.feature(key), state: value });
  const states = [
    state(FEATURE.MONTH_ENERGY, summary.month.energyKwh),
    state(FEATURE.MONTH_COST, summary.month.cost),
    state(FEATURE.MONTH_SESSIONS, summary.month.count),
    state(FEATURE.YEAR_ENERGY, summary.year.energyKwh),
    state(FEATURE.YEAR_COST, summary.year.cost),
    state(FEATURE.YEAR_SESSIONS, summary.year.count),
  ];
  const { last } = summary;
  if (last) {
    if (last.energyKwh !== null) states.push(state(FEATURE.LAST_ENERGY, last.energyKwh));
    if (last.cost !== null) states.push(state(FEATURE.LAST_COST, last.cost));
    if (last.durationMinutes !== null) {
      states.push(state(FEATURE.LAST_DURATION, last.durationMinutes));
    }
    if (last.station) {
      states.push({
        device_feature_external_id: ids.feature(FEATURE.LAST_STATION),
        text: last.station.slice(0, 200),
      });
    }
  }
  return states;
}

export const badge = {
  key: DEVICE_TYPE,

  deviceExternalId(gladys) {
    return gladys.externalIds(DEVICE_TYPE, PLATFORM_DEVICE_ID).device;
  },

  buildDevice(gladys) {
    const ids = gladys.externalIds(DEVICE_TYPE, PLATFORM_DEVICE_ID);
    return {
      name: 'Chargemap badge',
      external_id: ids.device,
      // Polled every minute by Gladys; the refresh interval of the config is
      // applied by skipping polls (createPoller in ./index.js), so the user
      // can change it without re-creating the device.
      should_poll: true,
      poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
      features: [
        sensor(ids, FEATURE.LAST_ENERGY, 'Last session energy', {
          ...ENERGY,
          type: DEVICE_FEATURE_TYPES.ELECTRICAL_VEHICLE_CHARGE.LAST_CHARGE_ENERGY_ADDED,
          max: 1000,
        }),
        sensor(ids, FEATURE.LAST_COST, 'Last session cost', { ...COST, max: 10000 }),
        sensor(ids, FEATURE.LAST_DURATION, 'Last session duration', {
          category: DEVICE_FEATURE_CATEGORIES.DURATION,
          type: DEVICE_FEATURE_TYPES.DURATION.INTEGER,
          unit: DEVICE_FEATURE_UNITS.MINUTES,
          min: 0,
          max: 10080,
        }),
        {
          ...sensor(ids, FEATURE.LAST_STATION, 'Last session station', {
            category: DEVICE_FEATURE_CATEGORIES.TEXT,
            type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
            min: 0,
            max: 0,
          }),
          keep_history: false,
        },
        sensor(ids, FEATURE.MONTH_ENERGY, 'Energy this month', ENERGY),
        sensor(ids, FEATURE.MONTH_COST, 'Spending this month', COST),
        sensor(ids, FEATURE.MONTH_SESSIONS, 'Sessions this month', COUNT),
        sensor(ids, FEATURE.YEAR_ENERGY, 'Energy this year', ENERGY),
        sensor(ids, FEATURE.YEAR_COST, 'Spending this year', COST),
        sensor(ids, FEATURE.YEAR_SESSIONS, 'Sessions this year', COUNT),
      ],
    };
  },

  /**
   * Read the charge history and publish the values that changed.
   * Resolves `{ sessions, summary }`, for the scene events, the widget and
   * the actions of the caller.
   */
  async onPoll(gladys, { client, now = new Date() }) {
    const sessions = await client.getSessions();
    const summary = summarizeSessions(sessions, now);
    const foreign = sessions.find((s) => s.currency && s.currency !== 'EUR');
    if (foreign) {
      logger.warn(`Session in ${foreign.currency}: the amounts are published as euros`);
    }
    logger.info(
      `${sessions.length} sessions read, ${summary.month.count} this month (${summary.month.cost} €)`,
    );
    await gladys.publishChangedStates(buildStates(gladys, summary), { heartbeat: HEARTBEAT_MS });
    return { sessions, summary };
  },
};
