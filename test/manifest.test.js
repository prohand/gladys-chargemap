// -----------------------------------------------------------------------------
// Consistency checks between `gladys-assistant-integration.json` and the code.
// The manifest is validated by the store indexer, but nothing there can know
// which handlers the code actually registers — these tests keep both in sync.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../src/app.js';
import { DEFAULT_CONFIG, MAX_POLL_FREQUENCY, MIN_POLL_FREQUENCY } from '../src/config.js';
import { CONNECTION_LOST_REASONS, SCENE_TRIGGERS, SPENDING_THRESHOLDS } from '../src/events.js';
import { LANGUAGES } from '../src/i18n.js';
import { PERIODS, SCENE_ACTIONS } from '../src/scenes.js';
import { WIDGETS } from '../src/widgets.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

// Every list of form fields the manifest can declare (same field grammar).
const allFields = [
  ...(manifest.config_schema ?? []),
  ...(manifest.contact_schema ?? []),
  ...[
    ...(manifest.actions ?? []),
    ...(manifest.scene_triggers ?? []),
    ...(manifest.scene_actions ?? []),
  ].flatMap((item) => item.fields ?? []),
  ...(manifest.widgets ?? []).flatMap((widget) => widget.settings ?? []),
];

// Manifest fields older Gladys releases reject as unknown, with the first
// release accepting them. The store validator refuses a manifest whose
// `gladys_version` minimum is lower: these tests catch it before a release.
const CAPABILITY_FIELDS = ['scene_triggers', 'scene_actions', 'widgets'];
const CAPABILITY_MIN_GLADYS_VERSION = [5, 1, 0];
const CATEGORIES_MIN_GLADYS_VERSION = [4, 86, 0];

const keysOf = (list) => (list ?? []).map((entry) => entry.key);

// Minimum version of the manifest `gladys_version` range, e.g. [5, 1, 0].
function minGladysVersion() {
  const match = manifest.gladys_version.match(/>=\s*(\d+)\.(\d+)\.(\d+)/);
  assert.ok(match, 'gladys_version must declare a minimum version');
  return match.slice(1).map(Number);
}

function isAtLeast(version, required) {
  for (let i = 0; i < required.length; i += 1) {
    if (version[i] !== required[i]) {
      return version[i] > required[i];
    }
  }
  return true;
}

test('every manifest action has a registered handler', async () => {
  // The SDK acks "not implemented" for an action key nobody registered.
  const gladys = createFakeGladys();
  registerHandlers(gladys);
  for (const action of manifest.actions ?? []) {
    const ack = await gladys.fake.action(action.key, {});
    assert.doesNotMatch(
      String(ack.error ?? ''),
      /not implemented/i,
      `manifest action "${action.key}" has no handler`,
    );
  }
});

test('declaring catalog categories requires Gladys >= 4.86.0', () => {
  // The store vocabulary itself is checked by the store validator (unknown
  // keys are dropped with a warning there) — what this test pins is the
  // coupling rule: older cores reject any unknown manifest field, so a
  // manifest declaring `categories` must not claim compatibility below the
  // first release that accepts it.
  assert.ok(manifest.categories.length >= 1 && manifest.categories.length <= 3);
  assert.ok(
    isAtLeast(minGladysVersion(), CATEGORIES_MIN_GLADYS_VERSION),
    `categories requires gladys_version >= 4.86.0, got "${manifest.gladys_version}"`,
  );
});

test('scene triggers, scene actions or widgets require Gladys >= 5.1.0', () => {
  const declared = CAPABILITY_FIELDS.filter((field) => manifest[field] !== undefined);
  if (declared.length > 0) {
    assert.ok(
      isAtLeast(minGladysVersion(), CAPABILITY_MIN_GLADYS_VERSION),
      `${declared.join(', ')} requires gladys_version >= 5.1.0, got "${manifest.gladys_version}"`,
    );
  }
});

test('the manifest scene triggers are the ones the code fires', () => {
  // A declared trigger the code never fires is a dead card in the scene
  // editor; a fired key the manifest lacks is a 404.
  assert.deepEqual(keysOf(manifest.scene_triggers).sort(), Object.values(SCENE_TRIGGERS).sort());
  for (const trigger of manifest.scene_triggers) {
    assert.ok(trigger.variables?.length > 0, `trigger "${trigger.key}" exposes no variable`);
  }
});

test('the trigger options match the values the code fires', () => {
  const field = (triggerKey, fieldKey) =>
    manifest.scene_triggers
      .find((t) => t.key === triggerKey)
      .fields.find((f) => f.key === fieldKey)
      .options.map((o) => o.value);
  assert.deepEqual(
    field(SCENE_TRIGGERS.MONTHLY_SPENDING_REACHED, 'threshold'),
    SPENDING_THRESHOLDS.map(String),
  );
  assert.deepEqual(
    field(SCENE_TRIGGERS.CONNECTION_LOST, 'reason'),
    Object.values(CONNECTION_LOST_REASONS),
  );
});

test('every manifest scene action and widget has a registered handler', async () => {
  // The SDK acks "not implemented" for a key nobody registered.
  const gladys = createFakeGladys();
  registerHandlers(gladys);
  assert.deepEqual(keysOf(manifest.scene_actions), Object.values(SCENE_ACTIONS));
  for (const action of manifest.scene_actions) {
    const ack = await gladys.fake.sceneAction(action.key, {});
    assert.doesNotMatch(
      String(ack.error ?? ''),
      /not implemented/i,
      `scene action "${action.key}"`,
    );
  }
  assert.deepEqual(keysOf(manifest.widgets), Object.values(WIDGETS));
  for (const widget of manifest.widgets) {
    const ack = await gladys.fake.widgetGet(widget.key);
    assert.equal(ack.success, true, `widget "${widget.key}"`);
  }
});

test('the period options of the scene action and the widget are the code ones', () => {
  const periods = Object.values(PERIODS);
  const [action] = manifest.scene_actions;
  const [widget] = manifest.widgets;
  for (const field of [action.fields[0], widget.settings[0]]) {
    assert.equal(field.key, 'period');
    assert.deepEqual(
      field.options.map((o) => o.value),
      periods,
    );
    assert.equal(field.default, PERIODS.MONTH);
  }
});

test('every multi-language text exists in English, French, German and Spanish', () => {
  // A text object is recognized by its `en` key, wherever it sits (labels,
  // descriptions, placeholders, options, sections, triggers, widgets...).
  const missing = [];
  const walk = (value, path) => {
    if (Array.isArray(value)) {
      value.forEach((item, i) => walk(item, `${path}[${i}]`));
    } else if (value && typeof value === 'object') {
      if (typeof value.en === 'string') {
        for (const lang of LANGUAGES) {
          if (!value[lang]) missing.push(`${path}.${lang}`);
        }
        return;
      }
      for (const [key, child] of Object.entries(value)) walk(child, `${path}.${key}`);
    }
  };
  walk(manifest, 'manifest');
  assert.deepEqual(missing, []);
});

test('config_schema defaults stay consistent with DEFAULT_CONFIG', () => {
  for (const field of manifest.config_schema) {
    if (field.default !== undefined) {
      assert.equal(
        DEFAULT_CONFIG[field.key],
        field.default,
        `DEFAULT_CONFIG.${field.key} must match the manifest default`,
      );
    }
  }
});

test('section fields are purely presentational', () => {
  const sections = manifest.config_schema.filter((f) => f.type === 'section');
  assert.ok(sections.length > 0, 'the configuration opens with an intro section');
  for (const section of sections) {
    // A section stores NO value: declaring `required`, `default` or
    // `placeholder` on it rejects the manifest, and its key must never leak
    // into the config the code manipulates.
    assert.equal(section.required, undefined, `section "${section.key}" must not be required`);
    assert.equal(section.default, undefined, `section "${section.key}" must not have a default`);
    assert.equal(
      section.placeholder,
      undefined,
      `section "${section.key}" must not have a placeholder`,
    );
    assert.ok(section.label?.en, `section "${section.key}" needs an English label`);
    assert.ok(
      !(section.key in DEFAULT_CONFIG),
      `section "${section.key}" stores no value and must not appear in DEFAULT_CONFIG`,
    );
    for (const link of section.links ?? []) {
      assert.match(link.url, /^https:\/\//, 'section links must be https');
    }
  }
});

test('dynamic selects declare a source and no static options', () => {
  for (const field of allFields.filter((f) => f.source !== undefined)) {
    assert.equal(field.source, 'devices', 'the only core-defined source in V1 is "devices"');
    assert.equal(
      field.options,
      undefined,
      `field "${field.key}": declaring source and options together rejects the manifest`,
    );
  }
});

test('the refresh interval bounds match the code', () => {
  const field = manifest.config_schema.find((f) => f.key === 'poll_frequency');
  assert.equal(field.min, MIN_POLL_FREQUENCY);
  assert.equal(field.max, MAX_POLL_FREQUENCY);
});

test('the password is a secret field', () => {
  // A secret is masked in the Configuration screen and never sent back in
  // clear to the browser.
  const field = manifest.config_schema.find((f) => f.key === 'password');
  assert.equal(field.type, 'secret');
});

test('the catalog description exists in English, French, German and Spanish', () => {
  for (const lang of LANGUAGES) {
    assert.ok(manifest.description[lang], `description.${lang} is missing`);
  }
});

test('the manifest version is the package version, and the image is tagged with it', () => {
  // The Release workflow writes all three: a mismatch means one was edited by
  // hand, and Gladys would offer a version whose image is another one.
  assert.equal(manifest.version, pkg.version, 'manifest version must match package.json');
  assert.ok(
    manifest.docker_image.endsWith(`:${manifest.version}`),
    `docker_image must be tagged :${manifest.version}, got "${manifest.docker_image}"`,
  );
});

test('the catalog description holds 10 to 100 characters per language', () => {
  // A store rule (the catalog card is short): a longer text rejects the
  // manifest.
  assert.ok(manifest.description.en, 'the description needs an English text');
  for (const [lang, text] of Object.entries(manifest.description)) {
    assert.ok(
      text.length >= 10 && text.length <= 100,
      `description.${lang} has ${text.length} characters (10 to 100 allowed)`,
    );
  }
});

test('field placeholders are multi-language objects', () => {
  // Like `label` and `description`: a plain string rejects the manifest.
  const withPlaceholder = allFields.filter((f) => f.placeholder !== undefined);
  for (const field of withPlaceholder) {
    assert.equal(typeof field.placeholder, 'object', `field "${field.key}": placeholder`);
    assert.ok(field.placeholder.en, `field "${field.key}": placeholder needs an English text`);
  }
});
