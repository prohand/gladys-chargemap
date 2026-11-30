// -----------------------------------------------------------------------------
// Languages of the texts the code shows (action messages, connection status,
// widget content): the four languages of the manifest.
//
// Gladys picks the user's language in a multi-language object, with `en` as
// the fallback: every text built here carries the four of them.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Number and date formats of each language.
const LOCALES = { en: 'en-GB', fr: 'fr-FR', de: 'de-DE', es: 'es-ES' };

/** The locale of a language, `en-GB` for one the integration does not speak. */
export function localeOf(language) {
  return LOCALES[language] ?? LOCALES.en;
}

/** One of LANGUAGES, `en` for any other. */
export function supportedLanguage(language) {
  return LANGUAGES.includes(language) ? language : 'en';
}

/**
 * Build a multi-language object by calling `build(language, locale)` for
 * each language.
 */
export function translate(build) {
  return Object.fromEntries(LANGUAGES.map((lang) => [lang, build(lang, localeOf(lang))]));
}

/** An amount in euros, 2 decimals: "12.50" (en), "12,50" (fr). */
export function formatEuros(value, locale) {
  return value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** An energy in kWh, up to 3 decimals: "7.5" (en), "7,5" (fr). */
export function formatKwh(value, locale) {
  return value.toLocaleString(locale, { maximumFractionDigits: 3 });
}

/** A date, day only: "29/11/2026" (en-GB, fr), "29.11.2026" (de). */
export function formatDay(date, locale) {
  return date.toLocaleDateString(locale);
}

/** A date and time, without seconds. */
export function formatDateTime(date, locale) {
  return date.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
}
