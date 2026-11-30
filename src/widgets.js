// -----------------------------------------------------------------------------
// Dashboard widgets (manifest `widgets`): the content the core renders.
//
// One widget, "Chargemap badge": the totals of the month (or of the year,
// per widget setting), the last session, the connection state, a refresh
// button and a link to the charges on chargemap.com. Built from the last
// history read kept in memory (src/app.js): showing the widget never calls
// Chargemap.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { formatDateTime, formatEuros, formatKwh, localeOf, supportedLanguage } from './i18n.js';
import { PERIODS, normalizePeriod } from './scenes.js';

// Widget keys: part of the users' dashboards, never rename one.
export const WIDGETS = { BADGE: 'badge_summary' };

// Action of the refresh button of the widget (onWidgetAction).
export const WIDGET_ACTIONS = { REFRESH: 'refresh' };

// The widget content changes at most once per history read (15 minutes at
// least) and the app nudges the core after each read: no need for a short TTL.
export const WIDGET_TTL_SECONDS = 600;

const CHARGES_URL = 'https://chargemap.com/user/charges';

// States of the connection to Chargemap, as src/app.js tracks them.
export const CONNECTION_STATES = {
  UNKNOWN: 'unknown',
  CONNECTED: 'connected',
  AUTH_REFUSED: 'auth_refused',
  UNREACHABLE: 'unreachable',
  MISSING_CREDENTIALS: 'missing_credentials',
};

const CONNECTION = {
  [CONNECTION_STATES.UNKNOWN]: {
    color: WIDGET_COLORS.INFO,
    text: { en: 'Connecting…', fr: 'Connexion…', de: 'Verbindung…', es: 'Conectando…' },
  },
  [CONNECTION_STATES.CONNECTED]: {
    color: WIDGET_COLORS.SUCCESS,
    text: { en: 'Connected', fr: 'Connecté', de: 'Verbunden', es: 'Conectado' },
  },
  [CONNECTION_STATES.AUTH_REFUSED]: {
    color: WIDGET_COLORS.DANGER,
    text: {
      en: 'Sign-in refused',
      fr: 'Connexion refusée',
      de: 'Anmeldung abgelehnt',
      es: 'Acceso rechazado',
    },
  },
  [CONNECTION_STATES.UNREACHABLE]: {
    color: WIDGET_COLORS.WARNING,
    text: { en: 'Unreachable', fr: 'Injoignable', de: 'Nicht erreichbar', es: 'Inaccesible' },
  },
  [CONNECTION_STATES.MISSING_CREDENTIALS]: {
    color: WIDGET_COLORS.NEUTRAL,
    text: {
      en: 'Not configured',
      fr: 'Non configuré',
      de: 'Nicht konfiguriert',
      es: 'Sin configurar',
    },
  },
};

// Texts of the widget, per language (labels ≤ 24 characters on the tiles,
// ≤ 40 in the status list, ≤ 24 on the buttons).
const TEXT = {
  spending: {
    [PERIODS.MONTH]: {
      en: 'Spending this month',
      fr: 'Dépenses du mois',
      de: 'Ausgaben im Monat',
      es: 'Gasto del mes',
    },
    [PERIODS.YEAR]: {
      en: 'Spending this year',
      fr: 'Dépenses de l’année',
      de: 'Ausgaben im Jahr',
      es: 'Gasto del año',
    },
  },
  energy: {
    [PERIODS.MONTH]: {
      en: 'Energy this month',
      fr: 'Énergie du mois',
      de: 'Energie im Monat',
      es: 'Energía del mes',
    },
    [PERIODS.YEAR]: {
      en: 'Energy this year',
      fr: 'Énergie de l’année',
      de: 'Energie im Jahr',
      es: 'Energía del año',
    },
  },
  sessions: {
    [PERIODS.MONTH]: {
      en: 'Sessions this month',
      fr: 'Sessions du mois',
      de: 'Ladevorgänge im Monat',
      es: 'Sesiones del mes',
    },
    [PERIODS.YEAR]: {
      en: 'Sessions this year',
      fr: 'Sessions de l’année',
      de: 'Ladevorgänge im Jahr',
      es: 'Sesiones del año',
    },
  },
  connection: { en: 'Connection', fr: 'Connexion', de: 'Verbindung', es: 'Conexión' },
  lastSession: {
    en: 'Last session',
    fr: 'Dernière session',
    de: 'Letzter Ladevorgang',
    es: 'Última sesión',
  },
  noSession: { en: 'None yet', fr: 'Aucune', de: 'Noch keiner', es: 'Ninguna' },
  station: { en: 'Station', fr: 'Borne', de: 'Ladestation', es: 'Estación' },
  energyOfSession: { en: 'Energy', fr: 'Énergie', de: 'Energie', es: 'Energía' },
  costOfSession: { en: 'Cost', fr: 'Coût', de: 'Kosten', es: 'Coste' },
  duration: { en: 'Duration', fr: 'Durée', de: 'Dauer', es: 'Duración' },
  notRead: {
    en: 'History not read yet',
    fr: 'Historique pas encore lu',
    de: 'Verlauf noch nicht gelesen',
    es: 'Historial aún no leído',
  },
  updated: {
    en: 'Updated',
    fr: 'Mis à jour le',
    de: 'Aktualisiert am',
    es: 'Actualizado el',
  },
  refresh: { en: 'Refresh', fr: 'Rafraîchir', de: 'Aktualisieren', es: 'Actualizar' },
  charges: { en: 'My charges', fr: 'Mes recharges', de: 'Meine Ladevorgänge', es: 'Mis recargas' },
};

// A tile value is a number or a string of at most 12 characters: the
// localized text when it fits, the plain number otherwise.
function tileValue(text, number) {
  return text.length <= 12 ? text : number;
}

const truncate = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

function formatDuration(minutes) {
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * Content of the "Chargemap badge" widget.
 * @param {object} options
 * @param {{ summary: object, readAt: Date } | null} options.read last history read
 * @param {string} options.connection one of CONNECTION_STATES
 * @param {boolean} options.configured the account credentials are filled in
 * @param {{ period?: string }} [options.settings] widget settings
 * @param {string} [options.language] language of the user
 */
export function buildBadgeWidget({ read, connection, configured, settings = {}, language }) {
  const lang = supportedLanguage(language);
  const locale = localeOf(lang);
  const t = (texts) => texts[lang];
  const period = normalizePeriod(settings.period);
  const components = [];

  if (read) {
    const totals = read.summary[period];
    components.push(
      {
        type: 'value',
        label: t(TEXT.spending[period]),
        value: tileValue(formatEuros(totals.cost, locale), totals.cost),
        unit: '€',
        icon: 'credit-card',
        color: WIDGET_COLORS.PRIMARY,
      },
      {
        type: 'value',
        label: t(TEXT.energy[period]),
        value: tileValue(formatKwh(totals.energyKwh, locale), totals.energyKwh),
        unit: 'kWh',
        icon: 'zap',
      },
      {
        type: 'value',
        label: t(TEXT.sessions[period]),
        value: totals.count,
        icon: 'battery-charging',
      },
      {
        type: 'text',
        variant: 'caption',
        text: `${t(TEXT.updated)} ${formatDateTime(read.readAt, locale)}`,
      },
    );
  } else {
    components.push({ type: 'text', variant: 'caption', text: t(TEXT.notRead) });
  }

  const state = CONNECTION[connection] ?? CONNECTION[CONNECTION_STATES.UNKNOWN];
  const items = [{ label: t(TEXT.connection), value: t(state.text), color: state.color }];
  if (read) {
    const { last } = read.summary;
    items.push({
      label: t(TEXT.lastSession),
      value: last ? formatDateTime(last.startedAt, locale) : t(TEXT.noSession),
      icon: 'calendar',
    });
    if (last?.station) {
      items.push({ label: t(TEXT.station), value: truncate(last.station, 40), icon: 'map-pin' });
    }
    if (last && last.energyKwh !== null) {
      items.push({
        label: t(TEXT.energyOfSession),
        value: `${formatKwh(last.energyKwh, locale)} kWh`,
        icon: 'zap',
      });
    }
    if (last && last.cost !== null) {
      items.push({
        label: t(TEXT.costOfSession),
        value: `${formatEuros(last.cost, locale)} €`,
        icon: 'credit-card',
      });
    }
    if (last && last.durationMinutes !== null) {
      items.push({
        label: t(TEXT.duration),
        value: formatDuration(last.durationMinutes),
        icon: 'clock',
      });
    }
  }
  components.push({ type: 'status', items });

  if (configured) {
    components.push({
      type: 'button',
      label: t(TEXT.refresh),
      icon: 'refresh-cw',
      style: 'primary',
      action: { key: WIDGET_ACTIONS.REFRESH },
    });
  }
  components.push({
    type: 'button',
    label: t(TEXT.charges),
    icon: 'external-link',
    style: 'secondary',
    link: { url: CHARGES_URL },
  });

  return { ttl_seconds: WIDGET_TTL_SECONDS, components };
}
