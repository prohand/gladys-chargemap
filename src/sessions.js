// -----------------------------------------------------------------------------
// Charging sessions: normalization and spending summary.
//
// Pure functions, no network: the Chargemap client (src/chargemap.js) hands the
// raw session list over, this module turns it into the values the badge device
// publishes (last session, current month, current year).
//
// Chargemap does not document the payload of its user area, and its field
// names have changed over the years: the normalizer accepts the usual
// spellings of each value instead of a single one, and skips an entry it
// cannot date rather than failing the whole poll.
// -----------------------------------------------------------------------------

// Candidate field names, in order of preference.
const FIELDS = {
  id: ['id', 'uuid', 'session_id', 'sessionId', 'charge_id', 'chargeId', 'reference'],
  start: [
    'start_date',
    'startDate',
    'started_at',
    'startedAt',
    'start',
    'begin_at',
    'beginAt',
    'start_datetime',
    'date',
  ],
  end: ['end_date', 'endDate', 'ended_at', 'endedAt', 'end', 'stop_at', 'stopAt', 'end_datetime'],
  energyKwh: [
    'energy_kwh',
    'energyKwh',
    'kwh',
    'energy',
    'consumption',
    'energy_delivered',
    'delivered_energy',
    'total_energy',
  ],
  energyWh: ['energy_wh', 'energyWh', 'wh'],
  cost: [
    'total_amount',
    'totalAmount',
    'amount_incl_tax',
    'amount',
    'total_price',
    'totalPrice',
    'price',
    'total_cost',
    'totalCost',
    'cost',
  ],
  currency: ['currency', 'currency_code', 'currencyCode'],
  station: [
    'station_name',
    'stationName',
    'pool_name',
    'poolName',
    'location_name',
    'locationName',
    'station',
    'pool',
    'location',
    'address',
  ],
  durationSeconds: ['duration_seconds', 'durationSeconds', 'duration'],
};

// Lists of sessions may come wrapped in an object (pagination envelope).
const LIST_KEYS = ['sessions', 'charges', 'items', 'data', 'results', 'list', 'records'];

function pick(raw, keys) {
  for (const key of keys) {
    if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '') {
      return raw[key];
    }
  }
  return undefined;
}

/**
 * Read a number from a JSON value: a number, a numeric string written the
 * French way ("12,34 €") or an object such as `{ amount: 12.34 }`.
 * Resolves `null` when there is no usable number.
 */
export function toNumber(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const cleaned = value
      .replace(/[\s\u00a0\u202f]/g, '')
      .replace(/[^\d,.-]/g, '')
      .replace(',', '.');
    if (cleaned === '' || cleaned === '-' || cleaned === '.') {
      return null;
    }
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (value && typeof value === 'object') {
    return toNumber(pick(value, ['amount', 'value', 'total', 'incl_tax', 'ttc']));
  }
  return null;
}

/** Read a date: ISO string, epoch seconds or epoch milliseconds. */
export function toDate(value) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  let date;
  if (typeof value === 'number') {
    // Epoch seconds stay below 1e11 until the year 5138.
    date = new Date(value < 1e11 ? value * 1000 : value);
  } else if (typeof value === 'string') {
    // "29/11/2026 18:05" (French display format) is not parsed by Date.
    const fr = value.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
    date = fr
      ? new Date(+fr[3], +fr[2] - 1, +fr[1], +(fr[4] ?? 0), +(fr[5] ?? 0), +(fr[6] ?? 0))
      : new Date(value);
  } else {
    return null;
  }
  return Number.isNaN(date.getTime()) ? null : date;
}

function toText(value) {
  if (typeof value === 'string') {
    return value.trim() || null;
  }
  if (value && typeof value === 'object') {
    return toText(pick(value, ['name', 'label', 'title', 'address']));
  }
  return null;
}

/**
 * Normalize one raw session. Resolves `null` for an entry without a start
 * date: it cannot be placed in a month, so it cannot be summed.
 */
export function normalizeSession(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const startedAt = toDate(pick(raw, FIELDS.start));
  if (!startedAt) {
    return null;
  }
  const endedAt = toDate(pick(raw, FIELDS.end));

  let energyKwh = toNumber(pick(raw, FIELDS.energyKwh));
  if (energyKwh === null) {
    const wh = toNumber(pick(raw, FIELDS.energyWh));
    energyKwh = wh === null ? null : wh / 1000;
  }

  const rawCost = pick(raw, FIELDS.cost);
  const cost = toNumber(rawCost);
  const currency =
    toText(pick(raw, FIELDS.currency)) ??
    (rawCost && typeof rawCost === 'object' ? toText(rawCost.currency) : null);

  let durationMinutes;
  if (endedAt && endedAt >= startedAt) {
    durationMinutes = Math.round((endedAt - startedAt) / 60000);
  } else {
    const seconds = toNumber(pick(raw, FIELDS.durationSeconds));
    durationMinutes = seconds === null ? null : Math.round(seconds / 60);
  }

  const id = pick(raw, FIELDS.id);
  return {
    id: id === undefined ? startedAt.toISOString() : String(id),
    startedAt,
    endedAt,
    energyKwh: energyKwh === null ? null : Math.max(0, energyKwh),
    cost: cost === null ? null : Math.max(0, cost),
    currency: currency ? currency.toUpperCase() : null,
    durationMinutes,
    station: toText(pick(raw, FIELDS.station)),
  };
}

/**
 * Normalize a session list payload (an array, or an object wrapping it),
 * newest first, without duplicates.
 */
export function parseSessions(payload) {
  let list = payload;
  if (list && !Array.isArray(list) && typeof list === 'object') {
    const key = LIST_KEYS.find((k) => Array.isArray(list[k]));
    list = key ? list[key] : [];
  }
  if (!Array.isArray(list)) {
    return [];
  }
  const byId = new Map();
  for (const raw of list) {
    const session = normalizeSession(raw);
    if (session && !byId.has(session.id)) {
      byId.set(session.id, session);
    }
  }
  return [...byId.values()].sort((a, b) => b.startedAt - a.startedAt);
}

const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;

function total(sessions) {
  let energyKwh = 0;
  let cost = 0;
  for (const s of sessions) {
    energyKwh += s.energyKwh ?? 0;
    cost += s.cost ?? 0;
  }
  return { count: sessions.length, energyKwh: round(energyKwh, 3), cost: round(cost, 2) };
}

/**
 * Summarize the sessions at `now`: the last session, the current calendar
 * month and the current calendar year (local time of the container, set
 * with the `TZ` variable). A session belongs to the period it started in.
 */
export function summarizeSessions(sessions, now = new Date()) {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const yearStart = new Date(now.getFullYear(), 0, 1);
  const past = sessions.filter((s) => s.startedAt <= now);
  return {
    last: past[0] ?? null,
    month: total(past.filter((s) => s.startedAt >= monthStart)),
    year: total(past.filter((s) => s.startedAt >= yearStart)),
  };
}
