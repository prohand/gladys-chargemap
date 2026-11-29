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

const logger = createLogger({ name: 'chargemap' });

const STATUS = {
  missingCredentials: {
    en: 'Enter the e-mail and password of your Chargemap account.',
    fr: 'Saisissez l’e-mail et le mot de passe de votre compte Chargemap.',
  },
  authRefused: {
    en: 'Chargemap refused the sign-in: check the e-mail and password.',
    fr: 'Chargemap a refusé la connexion : vérifiez l’e-mail et le mot de passe.',
  },
  unreachable: {
    en: 'Chargemap is unreachable for now, the integration will retry.',
    fr: 'Chargemap est injoignable pour le moment, l’intégration réessaiera.',
  },
};

const formatEuros = (value, locale) =>
  value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
      clientKey = key;
    }
    return client;
  }

  async function reportFailure(err) {
    if (err instanceof ChargemapAuthError) {
      authBlocked = true;
      logger.warn(`Sign-in refused: ${err.message}`);
      await gladys.setConnectionStatus(false, STATUS.authRefused);
    } else {
      logger.error('Chargemap request failed', err);
      await gladys.setConnectionStatus(false, STATUS.unreachable);
    }
  }

  // Apply the current config: publish the badge device, sign in, report.
  async function setupAccount() {
    authBlocked = false;
    pollDevice.reset();
    if (!currentClient()) {
      await gladys.publishDiscoveredDevices([]);
      await gladys.setConnectionStatus(false, STATUS.missingCredentials);
      return;
    }
    await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, config));
    try {
      await client.login();
      await gladys.setConnectionStatus(true);
    } catch (err) {
      await reportFailure(err);
    }
  }

  gladys.onScanRequest(async () => {
    const devices = hasCredentials(config) ? buildDiscoveredDevices(gladys, config) : [];
    await gladys.publishDiscoveredDevices(devices);
  });

  gladys.onPoll(async (device) => {
    if (!findBlueprintByDevice(gladys, device) || authBlocked || !currentClient()) {
      return;
    }
    try {
      await pollDevice(gladys, device, { client, config });
    } catch (err) {
      await reportFailure(err);
      return;
    }
    await gladys.setConnectionStatus(true);
  });

  // Configuration screen button: sign in, read the history now, publish it
  // and say what was found.
  gladys.onAction('test_connection', async () => {
    authBlocked = false;
    if (!currentClient()) {
      return STATUS.missingCredentials;
    }
    let summary;
    try {
      summary = await badge.onPoll(gladys, { client, config });
    } catch (err) {
      await reportFailure(err);
      if (err instanceof ChargemapAuthError) return STATUS.authRefused;
      throw err;
    }
    pollDevice.reset();
    await gladys.setConnectionStatus(true);
    return describeSummary(summary);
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
      await gladys
        .setConnectionStatus(false, {
          en: 'Initialization failed, check the integration logs.',
          fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
        })
        .catch(() => {});
    }
  });
}

/** Message of the test action, from a summary (see summarizeSessions). */
export function describeSummary(summary) {
  const { month, last } = summary;
  if (!last) {
    return {
      en: 'Connected to Chargemap: no charging session in the history yet.',
      fr: 'Connecté à Chargemap : aucune session de recharge dans l’historique.',
    };
  }
  const day = (locale) => last.startedAt.toLocaleDateString(locale);
  return {
    en: `Connected to Chargemap. This month: ${month.count} sessions, ${month.energyKwh} kWh, ${formatEuros(month.cost, 'en-GB')} €. Last session on ${day('en-GB')}.`,
    fr: `Connecté à Chargemap. Ce mois-ci : ${month.count} sessions, ${String(month.energyKwh).replace('.', ',')} kWh, ${formatEuros(month.cost, 'fr-FR')} €. Dernière session le ${day('fr-FR')}.`,
  };
}
