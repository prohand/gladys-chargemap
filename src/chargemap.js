// -----------------------------------------------------------------------------
// Chargemap cloud client.
//
// Chargemap publishes no API for its drivers' accounts. The website signs in
// through a Keycloak single sign-on (realm `chargemap`, client
// `cmp_community`) that refuses the password grant ("Client not allowed for
// direct access grants"), so the client follows the same steps as a browser:
//
//   1. GET  chargemap.com/auth/keycloak       -> 302 to the sign-in page
//   2. GET  the sign-in page                  -> HTML form `kc-form-login`
//   3. POST the e-mail and password           -> 302 back with a `code`
//   4. GET  chargemap.com/auth/keycloak?code= -> session cookies
//
// then reads the charge history of the user area with those cookies. Every
// request goes through the injected `fetch`, so the tests replay the whole
// flow without the network.
//
// The password and the cookies stay in memory: they are never logged.
// -----------------------------------------------------------------------------

import { parseSessions } from './sessions.js';

export const CHARGEMAP_URL = 'https://chargemap.com';
export const LOGIN_ENTRY_URL = `${CHARGEMAP_URL}/auth/keycloak`;
export const SIGNIN_HOST = 'signin.chargemap.com';
// Charge history of the user area (JSON). Not documented by Chargemap: it is
// the one place to adapt if the website changes.
export const SESSIONS_PATH = '/fr-fr/json/user/charges';

const MAX_REDIRECTS = 10;
const REQUEST_TIMEOUT_MS = 20000;
const USER_AGENT = 'Mozilla/5.0 (compatible; Gladys-Chargemap)';

/** Wrong e-mail or password, or an account the sign-in page holds back. */
export class ChargemapAuthError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ChargemapAuthError';
  }
}

/** Chargemap answered, but not what the client expected. */
export class ChargemapApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ChargemapApiError';
    this.status = status;
  }
}

/**
 * Minimal cookie jar: name=value per host or domain, enough for a session.
 * Attributes (path, expiry) are ignored: the jar lives as long as the client.
 */
export class CookieJar {
  constructor() {
    this.scopes = new Map();
  }

  store(url, response) {
    const host = new URL(url).hostname;
    const lines =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [response.headers.get('set-cookie')].filter(Boolean);
    for (const line of lines) {
      const [pair] = line.split(';');
      const index = pair.indexOf('=');
      if (index <= 0) continue;
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      // A cookie without a Domain attribute goes back to its host only; one
      // with `Domain=.chargemap.com` to the subdomains too.
      const domain = line
        .match(/;\s*domain=\.?([^;]+)/i)?.[1]
        ?.trim()
        .toLowerCase();
      const scope = domain ? `.${domain}` : host;
      if (!this.scopes.has(scope)) this.scopes.set(scope, new Map());
      this.scopes.get(scope).set(name, value);
    }
  }

  header(url) {
    const host = new URL(url).hostname;
    const pairs = [];
    for (const [scope, cookies] of this.scopes) {
      const matches = scope.startsWith('.')
        ? host === scope.slice(1) || host.endsWith(scope)
        : host === scope;
      if (matches) {
        for (const [name, value] of cookies) pairs.push(`${name}=${value}`);
      }
    }
    return pairs.join('; ');
  }

  clear() {
    this.scopes.clear();
  }
}

/** Decode the HTML entities Keycloak writes in attribute values. */
function decodeHtml(value) {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/**
 * Find the action URL of the Keycloak login form in the sign-in page.
 * Resolves `null` when the page holds no such form.
 */
export function findLoginFormAction(html) {
  const forms = html.match(/<form\b[^>]*>/gi) ?? [];
  const form = forms.find((tag) => /id=["']kc-form-login["']/i.test(tag)) ?? forms[0];
  const action = form?.match(/action=["']([^"']+)["']/i)?.[1];
  return action ? decodeHtml(action) : null;
}

/** The error Keycloak shows above the form, if any (for the logs). */
export function findLoginError(html) {
  const match = html.match(
    /<(?:span|div)[^>]*(?:id=["']input-error["']|class=["'][^"']*(?:kc-feedback-text|alert-error)[^"']*["'])[^>]*>([\s\S]*?)<\/(?:span|div)>/i,
  );
  return match ? decodeHtml(match[1].replace(/<[^>]+>/g, '').trim()) : null;
}

/**
 * Create a Chargemap client for one account.
 * @param {{ email: string, password: string, fetch?: typeof fetch }} options
 */
export function createChargemapClient({ email, password, fetch = globalThis.fetch }) {
  const jar = new CookieJar();
  let loggedIn = false;

  async function request(url, init = {}) {
    const headers = {
      'user-agent': USER_AGENT,
      'accept-language': 'fr-FR,fr;q=0.9,en;q=0.8',
      ...init.headers,
    };
    const cookie = jar.header(url);
    if (cookie) headers.cookie = cookie;
    const response = await fetch(url, {
      ...init,
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    jar.store(url, response);
    return response;
  }

  // Follow the redirects by hand: each hop sets cookies the next one needs.
  async function follow(url, init = {}) {
    let current = url;
    let response = await request(current, init);
    for (let hop = 0; hop < MAX_REDIRECTS; hop += 1) {
      const location = response.headers.get('location');
      if (response.status < 300 || response.status >= 400 || !location) {
        return { response, url: current };
      }
      current = new URL(location, current).toString();
      response = await request(current);
    }
    throw new ChargemapApiError('Too many redirects from Chargemap', response.status);
  }

  async function login() {
    if (!email || !password) {
      throw new ChargemapAuthError('Chargemap e-mail and password are not configured');
    }
    jar.clear();
    loggedIn = false;

    // 1-2. Reach the sign-in page through the website, which picks the
    // client, the redirect URI and the anti-forgery `state`.
    const { response: page, url: pageUrl } = await follow(LOGIN_ENTRY_URL);
    if (new URL(pageUrl).hostname !== SIGNIN_HOST || !page.ok) {
      throw new ChargemapApiError(
        `Unexpected Chargemap sign-in page (HTTP ${page.status})`,
        page.status,
      );
    }
    const action = findLoginFormAction(await page.text());
    if (!action) {
      throw new ChargemapApiError('Chargemap sign-in form not found', page.status);
    }

    // 3. Post the credentials. Success is a redirect back to the website;
    // the form shown again (HTTP 200) means they were refused.
    const formUrl = new URL(action, pageUrl).toString();
    const posted = await request(formUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ username: email, password, credentialId: '' }).toString(),
    });
    const location = posted.headers.get('location');
    if (posted.status < 300 || posted.status >= 400 || !location) {
      const reason = posted.ok ? findLoginError(await posted.text()) : null;
      throw new ChargemapAuthError(
        reason ? `Chargemap refused the sign-in: ${reason}` : 'Chargemap refused the sign-in',
      );
    }
    const back = new URL(location, formUrl);
    if (back.hostname === SIGNIN_HOST || !back.searchParams.has('code')) {
      // Keycloak asks for a required action (new terms, password update...).
      throw new ChargemapAuthError(
        'Chargemap asks for an action on the account: sign in once on chargemap.com',
      );
    }

    // 4. Hand the code to the website, which opens the session.
    await follow(back.toString());
    loggedIn = true;
  }

  async function fetchSessionsOnce() {
    const { response, url } = await follow(`${CHARGEMAP_URL}${SESSIONS_PATH}`, {
      headers: { accept: 'application/json', 'x-requested-with': 'XMLHttpRequest' },
    });
    // Back on the sign-in page: the session expired.
    if (new URL(url).hostname === SIGNIN_HOST || response.status === 401) {
      return { expired: true };
    }
    if (!response.ok) {
      throw new ChargemapApiError(
        `Chargemap charge history unavailable (HTTP ${response.status})`,
        response.status,
      );
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new ChargemapApiError('Chargemap charge history is not JSON', response.status);
    }
    return { sessions: parseSessions(payload) };
  }

  /**
   * The charge sessions of the account, newest first. Signs in when needed,
   * and once more when the session expired.
   */
  async function getSessions() {
    if (!loggedIn) await login();
    let result = await fetchSessionsOnce();
    if (result.expired) {
      await login();
      result = await fetchSessionsOnce();
      if (result.expired) {
        throw new ChargemapAuthError('Chargemap closed the session right after the sign-in');
      }
    }
    return result.sessions;
  }

  return {
    login,
    getSessions,
    get loggedIn() {
      return loggedIn;
    },
  };
}
