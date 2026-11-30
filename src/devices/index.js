// -----------------------------------------------------------------------------
// Device registry.
//
// Each device type lives in its own file and exposes the same shape:
//   - key                                : short identifier (used in logs)
//   - deviceExternalId(gladys)           : the device external_id (for dispatch)
//   - buildDevice(gladys, config)        : the discovery payload sent to Gladys.
//     Every feature carries `name`, `min`, `max`, `read_only` and
//     `has_feedback`, even a text one (min: 0, max: 0)
//   - onPoll(gladys, { client, config }) : periodic read, for a device
//     published with a `poll_frequency` (see createPoller below)
// -----------------------------------------------------------------------------

import { DEVICE_POLL_FREQUENCIES } from '@gladysassistant/integration-sdk';
import { badge } from './badge.js';

export const DEVICE_BLUEPRINTS = [badge];

/**
 * Build the discovery payload for Gladys (all devices).
 */
export function buildDiscoveredDevices(gladys, config) {
  return DEVICE_BLUEPRINTS.map((bp) => bp.buildDevice(gladys, config));
}

/**
 * Find the blueprint that owns a given device, from its external_id
 * (used to route onPoll to the right device).
 */
export function findBlueprintByDevice(gladys, device) {
  return DEVICE_BLUEPRINTS.find((bp) => bp.deviceExternalId(gladys) === device.external_id);
}

// Gladys' poll ticks drift by a few milliseconds: a read due within the next
// half-minute runs now, so a 3600 s interval does not slip to 3660 s.
const POLL_TOLERANCE_MS = DEVICE_POLL_FREQUENCIES.EVERY_MINUTES / 2;

// A failed read (Chargemap down, network lost) is retried after 5 minutes,
// not at the next one-minute tick: no need to hammer a website that fails.
export const RETRY_DELAY_MS = 5 * 60 * 1000;

/**
 * Create the `onPoll` dispatcher: route the poll to the owner blueprint, at
 * the refresh interval the user chose (`poll_frequency` config, in seconds).
 *
 * Gladys polls a device at a fixed pace, at most once a minute: the device
 * declares that minute and the slower interval of the config is applied here
 * by skipping the polls in between.
 *
 * Resolves what the blueprint's onPoll resolved (or `true`) when the device
 * was read, `false` when the poll was skipped. A read that throws rejects, and is retried after RETRY_DELAY_MS
 * (or the refresh interval, if shorter). `reset()` makes the next poll read
 * at once (new credentials, manual refresh).
 */
export function createPoller() {
  const nextReads = new Map();
  async function pollDevice(gladys, device, context) {
    const blueprint = findBlueprintByDevice(gladys, device);
    if (!blueprint || typeof blueprint.onPoll !== 'function') {
      return false;
    }
    const now = Date.now();
    const nextRead = nextReads.get(device.external_id);
    if (nextRead !== undefined && now < nextRead - POLL_TOLERANCE_MS) {
      return false;
    }
    const interval = context.config.poll_frequency * 1000;
    let result;
    try {
      result = await blueprint.onPoll(gladys, context);
    } catch (err) {
      nextReads.set(device.external_id, now + Math.min(RETRY_DELAY_MS, interval));
      throw err;
    }
    nextReads.set(device.external_id, now + interval);
    return result ?? true;
  }
  pollDevice.reset = () => nextReads.clear();
  return pollDevice;
}
