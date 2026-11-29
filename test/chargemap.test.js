// The Chargemap client against a fake website and a fake Keycloak, served by
// an injected `fetch`: no network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ChargemapApiError,
  ChargemapAuthError,
  CookieJar,
  createChargemapClient,
  findLoginError,
  findLoginFormAction,
  LOGIN_ENTRY_URL,
  SESSIONS_PATH,
} from '../src/chargemap.js';

const SIGNIN = 'https://signin.chargemap.com/realms/chargemap';
const EMAIL = 'driver@example.com';
const PASSWORD = 'correct horse';

const LOGIN_PAGE = `<!DOCTYPE html><html><body>
<form id="kc-form-login" onsubmit="login.disabled = true; return true;"
  action="${SIGNIN}/login-actions/authenticate?session_code=abc&amp;execution=e1&amp;client_id=cmp_community&amp;tab_id=t1"
  method="post">
  <input id="username" name="username" type="text"><input id="password" name="password" type="password">
</form></body></html>`;

const REFUSED_PAGE = LOGIN_PAGE.replace(
  '</form>',
  '</form><span id="input-error" class="kc-feedback-text">Invalid username or password.</span>',
);

function redirect(location, cookies = []) {
  const headers = new Headers({ location });
  for (const cookie of cookies) headers.append('set-cookie', cookie);
  return new Response(null, { status: 302, headers });
}

/**
 * A fake chargemap.com + Keycloak. `history` is the JSON the charge history
 * returns; `expireNext` makes the next history call bounce to the sign-in.
 */
function fakeChargemap({ history = [], requiredAction = false, historyStatus = 200 } = {}) {
  const calls = [];
  const state = { expireNext: false, logins: 0 };
  async function fetch(url, init = {}) {
    const { origin, pathname, searchParams } = new URL(url);
    const cookie = init.headers?.cookie ?? '';
    calls.push({ url, method: init.method ?? 'GET', cookie, body: init.body });
    assert.equal(init.redirect, 'manual', 'the client follows the redirects itself');

    if (url === LOGIN_ENTRY_URL) {
      return redirect(`${SIGNIN}/protocol/openid-connect/auth?client_id=cmp_community&state=s1`, [
        'PHPSESSID=pre; Path=/; HttpOnly',
      ]);
    }
    if (url.startsWith(`${SIGNIN}/protocol/openid-connect/auth`)) {
      return new Response(LOGIN_PAGE, {
        status: 200,
        headers: { 'set-cookie': 'AUTH_SESSION_ID=kc1; Path=/realms/chargemap/; Secure' },
      });
    }
    if (pathname.endsWith('/login-actions/authenticate')) {
      assert.equal(searchParams.get('execution'), 'e1', 'the form action is HTML-decoded');
      assert.match(cookie, /AUTH_SESSION_ID=kc1/, 'the Keycloak cookie is sent back');
      const form = new URLSearchParams(init.body);
      if (form.get('username') !== EMAIL || form.get('password') !== PASSWORD) {
        return new Response(REFUSED_PAGE, { status: 200 });
      }
      if (requiredAction) {
        return redirect(`${SIGNIN}/login-actions/required-action?execution=TERMS_AND_CONDITIONS`);
      }
      return redirect('https://chargemap.com/auth/keycloak?state=s1&code=c0de');
    }
    if (origin === 'https://chargemap.com' && pathname === '/auth/keycloak') {
      assert.equal(searchParams.get('code'), 'c0de');
      state.logins += 1;
      return redirect('/fr-fr/user', [
        `PHPSESSID=logged${state.logins}; Path=/; HttpOnly`,
        'cm_remember=1; Domain=.chargemap.com; Path=/',
      ]);
    }
    if (url === 'https://chargemap.com/fr-fr/user') {
      return new Response('<html>dashboard</html>', { status: 200 });
    }
    if (url === `https://chargemap.com${SESSIONS_PATH}`) {
      if (state.expireNext || !cookie.includes('PHPSESSID=logged')) {
        state.expireNext = false;
        return redirect(LOGIN_ENTRY_URL);
      }
      if (historyStatus !== 200) {
        return new Response('oops', { status: historyStatus });
      }
      return typeof history === 'string'
        ? new Response(history, { status: 200 })
        : Response.json(history);
    }
    throw new Error(`unexpected request ${url}`);
  }
  return { fetch, calls, state };
}

test('findLoginFormAction reads the Keycloak form action', () => {
  assert.equal(
    findLoginFormAction(LOGIN_PAGE),
    `${SIGNIN}/login-actions/authenticate?session_code=abc&execution=e1&client_id=cmp_community&tab_id=t1`,
  );
  assert.equal(findLoginFormAction('<html>no form</html>'), null);
});

test('findLoginError reads the message shown above the form', () => {
  assert.equal(findLoginError(REFUSED_PAGE), 'Invalid username or password.');
  assert.equal(findLoginError(LOGIN_PAGE), null);
});

test('CookieJar sends a cookie back to its host and to the subdomains of its domain', () => {
  const jar = new CookieJar();
  const headers = new Headers();
  headers.append('set-cookie', 'a=1; Path=/');
  headers.append('set-cookie', 'b=2; Domain=.chargemap.com; Path=/');
  jar.store('https://chargemap.com/x', { headers });
  assert.equal(jar.header('https://chargemap.com/y'), 'a=1; b=2');
  assert.equal(jar.header('https://signin.chargemap.com/'), 'b=2');
  assert.equal(jar.header('https://example.com/'), '');
});

test('the client signs in like a browser, then reads the charge history', async () => {
  const site = fakeChargemap({
    history: {
      charges: [
        { id: 1, start_date: '2026-11-20T18:00:00Z', energy: 21.5, amount: '9,80 €' },
        { id: 2, start_date: '2026-11-27T08:00:00Z', energy: 10, amount: '4,00 €' },
      ],
    },
  });
  const client = createChargemapClient({ email: EMAIL, password: PASSWORD, fetch: site.fetch });
  const sessions = await client.getSessions();
  assert.equal(client.loggedIn, true);
  assert.deepEqual(
    sessions.map((s) => [s.id, s.energyKwh, s.cost]),
    [
      ['2', 10, 4],
      ['1', 21.5, 9.8],
    ],
  );
  const historyCall = site.calls.find((c) => c.url.endsWith(SESSIONS_PATH));
  assert.match(historyCall.cookie, /PHPSESSID=logged1/, 'the session cookie replaced the old one');
  assert.match(historyCall.cookie, /cm_remember=1/);

  await client.getSessions();
  assert.equal(site.state.logins, 1, 'the session is reused');
});

test('the client signs in again when the session expired', async () => {
  const site = fakeChargemap({ history: [] });
  const client = createChargemapClient({ email: EMAIL, password: PASSWORD, fetch: site.fetch });
  await client.getSessions();
  site.state.expireNext = true;
  assert.deepEqual(await client.getSessions(), []);
  assert.equal(site.state.logins, 2);
});

test('a wrong password is a ChargemapAuthError carrying the Keycloak message', async () => {
  const site = fakeChargemap();
  const client = createChargemapClient({ email: EMAIL, password: 'wrong', fetch: site.fetch });
  await assert.rejects(client.login(), (err) => {
    assert.ok(err instanceof ChargemapAuthError);
    assert.match(err.message, /Invalid username or password/);
    assert.doesNotMatch(err.message, /wrong/, 'the password never appears in a message');
    return true;
  });
  assert.equal(client.loggedIn, false);
});

test('a required action on the account is reported as an auth error', async () => {
  const site = fakeChargemap({ requiredAction: true });
  const client = createChargemapClient({ email: EMAIL, password: PASSWORD, fetch: site.fetch });
  await assert.rejects(client.login(), (err) => err instanceof ChargemapAuthError);
});

test('missing credentials fail without any request', async () => {
  const site = fakeChargemap();
  const client = createChargemapClient({ email: '', password: '', fetch: site.fetch });
  await assert.rejects(client.getSessions(), ChargemapAuthError);
  assert.equal(site.calls.length, 0);
});

test('an error page or a non-JSON history is a ChargemapApiError', async () => {
  const down = fakeChargemap({ historyStatus: 503 });
  const client = createChargemapClient({ email: EMAIL, password: PASSWORD, fetch: down.fetch });
  await assert.rejects(client.getSessions(), (err) => {
    assert.ok(err instanceof ChargemapApiError);
    assert.equal(err.status, 503);
    return true;
  });

  const html = fakeChargemap({ history: '<html>maintenance</html>' });
  const other = createChargemapClient({ email: EMAIL, password: PASSWORD, fetch: html.fetch });
  await assert.rejects(other.getSessions(), /not JSON/);
});
