// -----------------------------------------------------------------------------
// Handlers of the integration, registered on a Gladys client.
//
// Kept out of index.js so the tests run them against the SDK's fake Gladys
// (createFakeGladys) with a fake Chargemap client: index.js only creates the
// real client and connects.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { createChargemapClient, ChargemapAuthError } from './chargemap.js';
import { hasCredentials, normalizeConfig } from './config.js';
import { buildDiscoveredDevices, createPoller, findBlueprintByDevice } from './devices/index.js';
import { badge } from './devices/badge.js';
import { CONNECTION_LOST_REASONS, SCENE_TRIGGERS, createHistoryWatcher } from './events.js';
import { formatDay, formatEuros, formatKwh, translate } from './i18n.js';
import { SCENE_ACTIONS, refreshOutputs } from './scenes.js';
import { CONNECTION_STATES, WIDGETS, WIDGET_ACTIONS, buildBadgeWidget } from './widgets.js';

const logger = createLogger({ name: 'chargemap' });

// Connection status messages of the Configuration screen.
const STATUS = {
  [CONNECTION_STATES.MISSING_CREDENTIALS]: {
    en: 'Enter the e-mail and password of your Chargemap account.',
    fr: 'Saisissez l’e-mail et le mot de passe de votre compte Chargemap.',
    de: 'Geben Sie die E-Mail-Adresse und das Passwort Ihres Chargemap-Kontos ein.',
    es: 'Introduzca el correo electrónico y la contraseña de su cuenta Chargemap.',
  },
  [CONNECTION_STATES.AUTH_REFUSED]: {
    en: 'Chargemap refused the sign-in: check the e-mail and password.',
    fr: 'Chargemap a refusé la connexion : vérifiez l’e-mail et le mot de passe.',
    de: 'Chargemap hat die Anmeldung abgelehnt: Prüfen Sie E-Mail-Adresse und Passwort.',
    es: 'Chargemap rechazó el inicio de sesión: compruebe el correo electrónico y la contraseña.',
  },
  [CONNECTION_STATES.UNREACHABLE]: {
    en: 'Chargemap is unreachable for now, the integration will retry.',
    fr: 'Chargemap est injoignable pour le moment, l’intégration réessaiera.',
    de: 'Chargemap ist im Moment nicht erreichbar, die Integration versucht es erneut.',
    es: 'Chargemap no está disponible por ahora, la integración volverá a intentarlo.',
  },
};

const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: 'L’initialisation a échoué, consultez les logs de l’intégration.',
  de: 'Die Initialisierung ist fehlgeschlagen, sehen Sie in den Logs der Integration nach.',
  es: 'La inicialización falló, consulte los registros de la integración.',
};

const FAILED_STATES = [CONNECTION_STATES.AUTH_REFUSED, CONNECTION_STATES.UNREACHABLE];

/**
 * Register every handler of the integration on `gladys`.
 * @param {import('@gladysassistant/integration-sdk').GladysIntegration} gladys
 * @param {{ createClient?: typeof createChargemapClient }} [options]
 */
export function registerHandlers(gladys, { createClient = createChargemapClient } = {}) {
  let config = normalizeConfig();
  let client = null;
  let clientKey = null;
  // Set after a refused sign-in: polling stops until the credentials change
  // or the user runs the test action, so a wrong password is not retried
  // every few minutes (Chargemap could lock the account).
  let authBlocked = false;
  // State of the connection to Chargemap (CONNECTION_STATES), shown by the
  // status and the widget, and when it was lost.
  let connection = CONNECTION_STATES.UNKNOWN;
  let lostAt = null;
  let offlineMinutes = null;
  // Last state announced to the scenes (connection triggers). Only the
  // automatic reads announce: a state changed by an action waits for the
  // next poll, so a scene reacting to the event cannot loop through it.
  let announced = CONNECTION_STATES.UNKNOWN;
  // Last history read ({ summary, readAt }), shown by the widget.
  let lastRead = null;
  let watchHistory = createHistoryWatcher();
  const pollDevice = createPoller();

  // One client per account; a new one when the credentials change.
  function currentClient() {
    if (!hasCredentials(config)) {
      client = null;
      clientKey = null;
      return null;
    }
    const key = `${config.email}\n${config.password}`;
    if (key !== clientKey) {
      client = createClient({ email: config.email, password: config.password });
      // Maybe another account: a new baseline, so its whole history is not
      // announced as new sessions.
      watchHistory = createHistoryWatcher();
      lastRead = null;
      clientKey = key;
    }
    return client;
  }

  async function fireSceneEvent(key, data) {
    try {
      await gladys.publishSceneEvent(key, data);
    } catch (err) {
      // A scene event that does not go through must not fail the poll.
      logger.warn(`Scene event ${key} not published: ${err.message}`);
    }
  }

  // Report the connection state. `announce: false` for a read run by an
  // action (test button, scene action, widget button): the scenes learn the
  // change from the next automatic read, never as a consequence of an action.
  async function setConnection(next, { announce = true } = {}) {
    const previous = connection;
    connection = next;
    if (next === CONNECTION_STATES.CONNECTED) {
      await gladys.setConnectionStatus(true);
    } else {
      await gladys.setConnectionStatus(false, STATUS[next]);
    }
    if (previous !== next) {
      gladys.requestWidgetRefresh(WIDGETS.BADGE);
      if (
        FAILED_STATES.includes(next) &&
        [CONNECTION_STATES.CONNECTED, CONNECTION_STATES.UNKNOWN].includes(previous)
      ) {
        lostAt = Date.now();
      } else if (next === CONNECTION_STATES.CONNECTED && FAILED_STATES.includes(previous)) {
        offlineMinutes = lostAt === null ? null : Math.round((Date.now() - lostAt) / 60000);
        lostAt = null;
      }
    }
    if (announce) await announceConnection();
  }

  // Fire the connection scene triggers of the change since the last
  // announcement: one event per transition.
  async function announceConnection() {
    const previous = announced;
    const next = connection;
    if (previous === next) return;
    announced = next;
    if (
      FAILED_STATES.includes(next) &&
      [CONNECTION_STATES.CONNECTED, CONNECTION_STATES.UNKNOWN].includes(previous)
    ) {
      await fireSceneEvent(SCENE_TRIGGERS.CONNECTION_LOST, {
        reason:
          next === CONNECTION_STATES.AUTH_REFUSED
            ? CONNECTION_LOST_REASONS.AUTH_REFUSED
            : CONNECTION_LOST_REASONS.UNREACHABLE,
      });
    } else if (next === CONNECTION_STATES.CONNECTED && FAILED_STATES.includes(previous)) {
      await fireSceneEvent(SCENE_TRIGGERS.CONNECTION_RESTORED, {
        offline_minutes: offlineMinutes,
      });
    }
  }

  async function reportFailure(err, options) {
    if (err instanceof ChargemapAuthError) {
      authBlocked = true;
      logger.warn(`Sign-in refused: ${err.message}`);
      await setConnection(CONNECTION_STATES.AUTH_REFUSED, options);
    } else {
      logger.error('Chargemap request failed', err);
      await setConnection(CONNECTION_STATES.UNREACHABLE, options);
    }
  }

  // A history read went through: keep it for the widget, and nudge it.
  function keepRead({ summary }) {
    lastRead = { summary, readAt: new Date() };
    gladys.requestWidgetRefresh(WIDGETS.BADGE);
  }

  // Read the history now, on demand (test button, scene action, widget
  // button). It fires no scene event — a scene running this action on a
  // "new session" or connection event must not start itself again: the next
  // poll, due at once (reset), compares the history and fires what is new.
  async function readNow() {
    authBlocked = false;
    let read;
    try {
      read = await badge.onPoll(gladys, { client, config });
    } catch (err) {
      await reportFailure(err, { announce: false });
      throw err;
    }
    pollDevice.reset();
    keepRead(read);
    await setConnection(CONNECTION_STATES.CONNECTED, { announce: false });
    return read;
  }

  // Apply the current config: publish the badge device, sign in, report.
  async function setupAccount() {
    authBlocked = false;
    pollDevice.reset();
    if (!currentClient()) {
      lastRead = null;
      await gladys.publishDiscoveredDevices([]);
      await setConnection(CONNECTION_STATES.MISSING_CREDENTIALS);
      return;
    }
    await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, config));
    try {
      await client.login();
      await setConnection(CONNECTION_STATES.CONNECTED);
    } catch (err) {
      await reportFailure(err);
    }
  }

  gladys.onScanRequest(async () => {
    const devices = hasCredentials(config) ? buildDiscoveredDevices(gladys, config) : [];
    await gladys.publishDiscoveredDevices(devices);
  });

  gladys.onPoll(async (device) => {
    if (!findBlueprintByDevice(gladys, device)) return;
    if (authBlocked || !currentClient()) {
      // No read, but a change an action found (a refused sign-in stops the
      // polls) is still announced.
      await announceConnection();
      return;
    }
    let read;
    try {
      read = await pollDevice(gladys, device, { client, config });
    } catch (err) {
      await reportFailure(err);
      return;
    }
    if (read === false) {
      // Not due (refresh interval, retry delay): the connection state is
      // unchanged — a skipped poll after a failure is no restored
      // connection — but a change an action found is announced.
      await announceConnection();
      return;
    }
    await setConnection(CONNECTION_STATES.CONNECTED);
    if (typeof read === 'object') {
      keepRead(read);
      for (const event of watchHistory(read.sessions, read.summary)) {
        await fireSceneEvent(event.key, event.data);
      }
    }
  });

  // Configuration screen button: sign in, read the history now, publish it
  // and say what was found.
  gladys.onAction('test_connection', async () => {
    if (!currentClient()) {
      return STATUS[CONNECTION_STATES.MISSING_CREDENTIALS];
    }
    try {
      const { summary } = await readNow();
      return describeSummary(summary);
    } catch (err) {
      if (err instanceof ChargemapAuthError) return STATUS[CONNECTION_STATES.AUTH_REFUSED];
      throw err;
    }
  });

  // Scene action: read the history now and hand the totals of the chosen
  // period and the last session to the following actions. Throwing fails
  // this action only, the scene goes on.
  gladys.onSceneAction(SCENE_ACTIONS.REFRESH_HISTORY, async (fields = {}) => {
    if (!currentClient()) {
      throw new Error('Chargemap account not configured: enter the e-mail and password');
    }
    const { summary } = await readNow();
    return refreshOutputs(summary, fields.period);
  });

  gladys.onWidgetGet(WIDGETS.BADGE, async ({ settings, language } = {}) =>
    buildBadgeWidget({
      read: lastRead,
      connection,
      configured: hasCredentials(config),
      settings: settings ?? {},
      language,
    }),
  );

  gladys.onWidgetAction(WIDGETS.BADGE, async (actionKey) => {
    if (actionKey !== WIDGET_ACTIONS.REFRESH) {
      throw new Error(`Unknown widget action: ${actionKey}`);
    }
    if (!currentClient()) {
      return STATUS[CONNECTION_STATES.MISSING_CREDENTIALS];
    }
    try {
      const { summary } = await readNow();
      return describeSummary(summary);
    } catch (err) {
      if (err instanceof ChargemapAuthError) return STATUS[CONNECTION_STATES.AUTH_REFUSED];
      return STATUS[CONNECTION_STATES.UNREACHABLE];
    }
  });

  gladys.onConfigUpdated(async (newConfig) => {
    logger.info('Configuration updated');
    config = normalizeConfig(newConfig);
    await setupAccount();
  });

  gladys.on('connected', async () => {
    try {
      config = normalizeConfig(await gladys.getConfig());
      await setupAccount();
    } catch (err) {
      logger.error('Post-connection initialization failed', err);
      await gladys.setConnectionStatus(false, INIT_FAILED).catch(() => {});
    }
  });
}

/**
 * Message of the test action and of the widget refresh button, from a
 * summary (see summarizeSessions), in the four languages.
 */
export function describeSummary(summary) {
  const { month, last } = summary;
  if (!last) {
    return {
      en: 'Connected to Chargemap: no charging session in the history yet.',
      fr: 'Connecté à Chargemap : aucune session de recharge dans l’historique.',
      de: 'Mit Chargemap verbunden: noch kein Ladevorgang im Verlauf.',
      es: 'Conectado a Chargemap: todavía no hay ninguna sesión de recarga en el historial.',
    };
  }
  return translate((lang, locale) => {
    const energy = `${formatKwh(month.energyKwh, locale)} kWh`;
    const cost = `${formatEuros(month.cost, locale)} €`;
    const day = formatDay(last.startedAt, locale);
    switch (lang) {
      case 'fr':
        return `Connecté à Chargemap. Ce mois-ci : ${month.count} sessions, ${energy}, ${cost}. Dernière session le ${day}.`;
      case 'de':
        return `Mit Chargemap verbunden. Diesen Monat: ${month.count} Ladevorgänge, ${energy}, ${cost}. Letzter Ladevorgang am ${day}.`;
      case 'es':
        return `Conectado a Chargemap. Este mes: ${month.count} sesiones, ${energy}, ${cost}. Última sesión el ${day}.`;
      default:
        return `Connected to Chargemap. This month: ${month.count} sessions, ${energy}, ${cost}. Last session on ${day}.`;
    }
  });
}
