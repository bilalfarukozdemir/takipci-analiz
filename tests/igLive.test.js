const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { PROBE_JS, HARVEST_JS } = require('../.testbuild/lib/igLive.js');

function response(status, body, extra = {}) {
  return { status, ok: status >= 200 && status < 300, json: async () => body, ...extra };
}

function browser(script, replies, pathname = '/') {
  const messages = [];
  const requests = [];
  const intervals = [];
  const document = { cookie: 'ds_user_id=42; csrftoken=token' };
  const window = { location: { pathname }, ReactNativeWebView: { postMessage: raw => messages.push(JSON.parse(raw)) } };
  const context = vm.createContext({
    window, document,
    setInterval: fn => intervals.push(fn),
    setTimeout: fn => { fn(); },
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (!replies.length) throw new Error('Unexpected request');
      return replies.shift();
    },
  });
  vm.runInContext(script, context);
  return { messages, requests, intervals, document, window, context };
}

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };

/** Sözü elle tutulan sahte çerez silme; her çağrı ayrı bir söz döner. */
function fakeCookies() {
  const calls = [];
  return {
    calls,
    loads: 0,
    clearInstagramData() {
      let resolve, reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      calls.push({ resolve, reject });
      return promise;
    },
  };
}

function connectScreen(props = {}, { os = 'android', cookies = fakeCookies() } = {}) {
  const fs = require('node:fs');
  const path = require('node:path');
  const ts = require('typescript');
  const slots = [];
  const effects = [];
  let pending = [];
  let cursor = 0;
  const sameDeps = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useRef: value => { const i = cursor++; return slots[i] ||= { current: value }; },
    useState: initial => {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
    },
    useCallback: fn => fn,
    // Etkiler render sonrası, bağımlılık değişince çalışır; unmount temizlikleri çağırır.
    useEffect: (fn, deps) => {
      const i = cursor++;
      if (effects[i] && sameDeps(effects[i].deps, deps)) return;
      pending.push(() => {
        effects[i]?.cleanup?.();
        effects[i] = { deps, cleanup: fn() };
      });
    },
  };
  const native = {
    StyleSheet: { create: x => x }, View: 'View', Text: 'Text', ScrollView: 'ScrollView', ActivityIndicator: 'ActivityIndicator',
    Platform: { OS: os },
  };
  const delays = [];
  let stops = 0;
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, '../src/screens/Connect.tsx'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
  vm.runInNewContext(compiled, {
    module, exports: module.exports,
    setInterval: () => 0, clearInterval: () => {},
    setTimeout: (fn, ms) => { delays.push(ms); setImmediate(fn); },
    require: name => {
      if (name === 'react') return React;
      if (name === 'react-i18next') return { useTranslation: () => ({ t: key => key }) };
      if (name === 'react-native') return native;
      if (name === 'react-native-webview') return { WebView: 'WebView' };
      if (name === '../lib/igLive') return require('../.testbuild/lib/igLive.js');
      if (name === '../lib/fmt') return { sayi: String };
      if (name === '../theme') return { C: {}, S: {} };
      if (name === '../ui/kit') return { Btn: 'Btn', Card: 'Card', Header: 'Header' };
      if (name === '../../modules/ig-cookies') { cookies.loads++; return cookies; }
      throw new Error('Unexpected module ' + name);
    },
  });
  let finished = 0;
  let cleared = 0;
  let tree;
  const find = (node, predicate) => {
    if (!node || typeof node !== 'object') return null;
    if (predicate(node)) return node;
    for (const child of node.children || []) { const hit = find(child, predicate); if (hit) return hit; }
    return null;
  };
  const render = () => {
    cursor = 0;
    tree = module.exports.Connect({
      onBack: () => {}, onFinish: () => finished++, onSessionCleared: () => cleared++, ...props,
    });
    const web = find(tree, n => n.type === 'WebView');
    if (web) web.props.ref.current = { injectJavaScript: () => {}, stopLoading: () => stops++ };
    const run = pending;
    pending = [];
    run.forEach(effect => effect());
  };
  render();
  return {
    render,
    unmount: () => effects.forEach(e => e?.cleanup?.()),
    web: () => find(tree, n => n.type === 'WebView'),
    button: label => find(tree, n => n.type === 'Btn' && n.props.label === label),
    finished: () => finished,
    cleared: () => cleared,
    delays,
    stops: () => stops,
    cookies,
    message: (web, data) => web.props.onMessage({ nativeEvent: { data: JSON.stringify(data) } }),
  };
}

test('session is kept by default; only an account switch opens a clean window', () => {
  const screen = connectScreen();
  assert.equal(screen.web().props.incognito, false);
  screen.message(screen.web(), { t: 'state', logged: true, uid: '42', username: 'bilal' });
  screen.render();
  assert.ok(screen.button('connect.ready.fetchButton'));
  screen.button('connect.ready.switchAccount').props.onPress();
  screen.render();
  assert.equal(screen.web().props.key, 1);
  assert.equal(screen.web().props.incognito, true);
  assert.equal(screen.button('connect.ready.fetchButton'), null);
});

test('security check starts clean; a lost session keeps the trust cookie until it repeats', () => {
  const challenge = connectScreen();
  challenge.message(challenge.web(), { t: 'error', code: 'challenge' });
  challenge.render();
  challenge.button('connect.error.loginAgainButton').props.onPress();
  challenge.render();
  assert.equal(challenge.web().props.incognito, true);

  const session = connectScreen();
  session.message(session.web(), { t: 'error', code: 'session' });
  session.render();
  session.button('connect.error.loginAgainButton').props.onPress();
  session.render();
  assert.equal(session.web().props.incognito, false);
  session.message(session.web(), { t: 'error', code: 'session' });
  session.render();
  session.button('connect.error.loginAgainButton').props.onPress();
  session.render();
  assert.equal(session.web().props.incognito, true);
});

test('delete all data clears the session once when the next window opens', () => {
  const cleared = connectScreen({ clearSession: true });
  assert.equal(cleared.web().props.incognito, true);
  cleared.render();
  assert.equal(cleared.cleared(), 1);
});

test('android keeps the incognito path and never loads the cookie module', () => {
  const screen = connectScreen({ clearSession: true });
  assert.equal(screen.web().props.onContentProcessDidTerminate, undefined);
  screen.message(screen.web(), { t: 'state', logged: true, uid: '42' });
  screen.render();
  screen.button('connect.ready.switchAccount').props.onPress();
  screen.render();
  assert.equal(screen.web().props.incognito, true);
  screen.message(screen.web(), { t: 'error', code: 'challenge' });
  screen.render();
  screen.button('connect.error.loginAgainButton').props.onPress();
  screen.render();
  assert.equal(screen.web().props.incognito, true);
  assert.equal(screen.cookies.loads, 0);
  assert.equal(screen.cookies.calls.length, 0);
});

test('ios delete all data waits for cookie removal before loading the login page', async () => {
  const screen = connectScreen({ clearSession: true }, { os: 'ios' });
  assert.equal(screen.web(), null);
  await settle();
  assert.equal(screen.cookies.calls.length, 1);
  assert.equal(screen.cleared(), 0);
  await settle();
  screen.cookies.calls[0].resolve();
  await settle();
  screen.render();
  assert.equal(screen.cleared(), 1);
  assert.equal(screen.web().props.incognito, false);
  assert.equal(screen.web().props.key, 0);
  screen.render();
  await settle();
  assert.equal(screen.cookies.calls.length, 1);
});

test('ios keeps the session by default without touching cookies', () => {
  const screen = connectScreen({}, { os: 'ios' });
  assert.equal(screen.web().props.incognito, false);
  assert.equal(screen.cookies.loads, 0);
});

test('ios account switch clears cookies, then opens a new persistent window', async () => {
  const screen = connectScreen({}, { os: 'ios' });
  screen.message(screen.web(), { t: 'state', logged: true, uid: '42' });
  screen.render();
  screen.button('connect.ready.switchAccount').props.onPress();
  screen.render();
  assert.equal(screen.web(), null);
  await settle();
  assert.equal(screen.cookies.calls.length, 1);
  await settle();
  screen.cookies.calls[0].resolve();
  await settle();
  screen.render();
  assert.equal(screen.web().props.key, 1);
  assert.equal(screen.web().props.incognito, false);
  assert.equal(screen.cleared(), 1);
});

test('ios security check clears cookies; first lost session keeps them', async () => {
  const challenge = connectScreen({}, { os: 'ios' });
  challenge.message(challenge.web(), { t: 'error', code: 'challenge' });
  challenge.render();
  challenge.button('connect.error.loginAgainButton').props.onPress();
  challenge.render();
  assert.equal(challenge.web(), null);
  await settle();
  assert.equal(challenge.cookies.calls.length, 1);
  await settle();
  challenge.cookies.calls[0].resolve();
  await settle();
  challenge.render();
  assert.equal(challenge.web().props.incognito, false);

  const session = connectScreen({}, { os: 'ios' });
  session.message(session.web(), { t: 'error', code: 'session' });
  session.render();
  session.button('connect.error.loginAgainButton').props.onPress();
  session.render();
  assert.ok(session.web());
  await settle();
  assert.equal(session.cookies.calls.length, 0);
  session.message(session.web(), { t: 'error', code: 'session' });
  session.render();
  session.button('connect.error.loginAgainButton').props.onPress();
  session.render();
  assert.equal(session.web(), null);
  await settle();
  assert.equal(session.cookies.calls.length, 1);
});

test('ios failed cookie removal never falls back to the old session', async () => {
  const screen = connectScreen({ clearSession: true }, { os: 'ios' });
  await settle();
  screen.cookies.calls[0].reject(new Error('fail'));
  await settle();
  screen.render();
  assert.equal(screen.web(), null);
  assert.equal(screen.cleared(), 0);
  assert.ok(screen.button('connect.error.retryButton'));
  screen.button('connect.error.retryButton').props.onPress();
  screen.render();
  assert.equal(screen.web(), null);
  await settle();
  assert.equal(screen.cookies.calls.length, 2);
  await settle();
  screen.cookies.calls[1].resolve();
  await settle();
  screen.render();
  assert.ok(screen.web());
  assert.equal(screen.cleared(), 1);
});

test('ios missing native module is reported as a failure', async () => {
  const cookies = fakeCookies();
  cookies.clearInstagramData = () => { throw new Error('missing'); };
  const screen = connectScreen({ clearSession: true }, { os: 'ios', cookies });
  await settle();
  screen.render();
  assert.equal(screen.web(), null);
  assert.equal(screen.cleared(), 0);
  assert.ok(screen.button('connect.error.retryButton'));
});

test('ios late cookie result after the screen closes is ignored', async () => {
  for (const settleWith of ['resolve', 'reject']) {
    const closed = connectScreen({ clearSession: true }, { os: 'ios' });
    closed.unmount();
    await settle();
    closed.cookies.calls[0][settleWith](new Error('late'));
    await settle();
    closed.render();
    assert.equal(closed.cleared(), 0);
    assert.equal(closed.button('connect.error.retryButton'), null);
  }
});

test('ios web process crash: error while fetching, bounded reload on the login page', async () => {
  const screen = connectScreen({}, { os: 'ios' });
  screen.message(screen.web(), { t: 'state', logged: true, uid: '42' });
  screen.render();
  screen.button('connect.ready.fetchButton').props.onPress();
  screen.render();
  screen.web().props.onContentProcessDidTerminate({});
  screen.render();
  assert.ok(screen.button('connect.error.retryButton'));
  screen.button('connect.error.retryButton').props.onPress();
  screen.render();
  assert.equal(screen.web().props.key, 1);
  assert.equal(screen.button('connect.ready.fetchButton'), null);
  await settle();
  assert.equal(screen.cookies.calls.length, 0);

  const login = connectScreen({}, { os: 'ios' });
  login.web().props.onContentProcessDidTerminate({});
  login.render();
  assert.equal(login.web().props.key, 1);
  login.web().props.onContentProcessDidTerminate({});
  login.render();
  assert.equal(login.web().props.key, 2);
  login.web().props.onContentProcessDidTerminate({});
  login.render();
  assert.equal(login.web().props.key, 2);
  assert.ok(login.button('connect.error.retryButton'));
});

test('session error cannot be revived by stale messages; retry creates a new login window', () => {
  const screen = connectScreen();
  const oldWeb = screen.web();
  screen.message(oldWeb, { t: 'state', logged: true, uid: '42' });
  screen.render();
  screen.button('connect.ready.fetchButton').props.onPress();
  screen.render();
  screen.message(screen.web(), { t: 'error', code: 'session' });
  screen.render();
  screen.message(screen.web(), { t: 'state', logged: true, uid: '42' });
  screen.message(screen.web(), { t: 'done' });
  screen.render();
  assert.ok(screen.button('connect.error.loginAgainButton'));
  assert.equal(screen.finished(), 0);
  screen.button('connect.error.loginAgainButton').props.onPress();
  screen.render();
  assert.equal(screen.web().props.key, 1);
  assert.equal(screen.web().props.incognito, false);
  screen.message(oldWeb, { t: 'state', logged: true, uid: '42' });
  screen.render();
  assert.equal(screen.button('connect.ready.fetchButton'), null);
  screen.message(screen.web(), { t: 'state', logged: true, uid: '99' });
  screen.render();
  assert.ok(screen.button('connect.ready.fetchButton'));
});

test('security errors stop completion and require fresh login instead of automatic fetch', () => {
  const screen = connectScreen();
  screen.message(screen.web(), { t: 'state', logged: true, uid: '42' });
  screen.render();
  screen.button('connect.ready.fetchButton').props.onPress();
  screen.render();
  screen.message(screen.web(), { t: 'error', code: 'challenge' });
  screen.message(screen.web(), { t: 'done' });
  screen.render();
  assert.equal(screen.finished(), 0);
  screen.button('connect.error.loginAgainButton').props.onPress();
  screen.render();
  assert.equal(screen.web().props.key, 1);
  assert.equal(screen.button('connect.ready.fetchButton'), null);
});

test('stale account cookie with 401 never reports logged in and is not polled repeatedly', async () => {
  const b = browser(PROBE_JS, [response(401, { message: 'login_required' })]);
  await settle();
  for (let i = 0; i < 10; i++) b.intervals[0]();
  await settle();
  assert.equal(b.requests.length, 1);
  assert.deepEqual(b.messages, [{ t: 'error', code: 'session' }]);
});

test('valid current account is confirmed by server and revoked cookie reports logout', async () => {
  const b = browser(PROBE_JS, [response(200, { status: 'ok', user: { pk: 42 } })]);
  await settle();
  assert.deepEqual(b.messages, [{ t: 'state', logged: true, uid: '42' }]);
  assert.equal(b.requests[0].options.credentials, 'include');
  b.document.cookie = '';
  b.intervals[0]();
  assert.deepEqual(b.messages[1], { t: 'state', logged: false, uid: '' });
});

test('confirmed account name reaches the screen', async () => {
  const b = browser(PROBE_JS, [response(200, { status: 'ok', user: { pk: 42, username: 'bilal' } })]);
  await settle();
  assert.deepEqual(b.messages, [{ t: 'state', logged: true, uid: '42', username: 'bilal' }]);
});

test('login page with old cookie does not claim authentication or request lists', async () => {
  const b = browser(PROBE_JS, [], '/accounts/login/');
  await settle();
  assert.equal(b.requests.length, 0);
  assert.deepEqual(b.messages, [{ t: 'state', logged: false, uid: '' }]);
});

test('checkpoint page reports security check once without requests', async () => {
  const b = browser(PROBE_JS, [], '/challenge/123/');
  for (let i = 0; i < 10; i++) b.intervals[0]();
  assert.equal(b.requests.length, 0);
  assert.deepEqual(b.messages, [{ t: 'error', code: 'challenge' }]);
});

test('200 login_required and mismatched account are not accepted as valid sessions', async () => {
  for (const body of [{ status: 'fail', message: 'login_required' }, { user: { pk: 99 } }]) {
    const b = browser(PROBE_JS, [response(200, body)]);
    await settle();
    assert.deepEqual(b.messages, [{ t: 'error', code: 'session' }]);
  }
});

test('unexpected answer from the login check does not block a valid cookie session', async () => {
  for (const reply of [
    response(400, { status: 'fail', message: 'useragent mismatch' }),
    response(200, { status: 'ok' }),
    response(500, null, { json: async () => { throw new Error('html'); } }),
  ]) {
    const b = browser(PROBE_JS, [reply]);
    await settle();
    assert.deepEqual(b.messages, [{ t: 'state', logged: true, uid: '42' }]);
    for (let i = 0; i < 5; i++) b.intervals[0]();
    await settle();
    assert.equal(b.requests.length, 1);
  }
});

test('list fetch error carries status and Instagram message for diagnosis', async () => {
  const b = browser(HARVEST_JS, [
    response(200, { user: { follower_count: 1, following_count: 1 } }),
    response(400, { status: 'fail', message: 'useragent mismatch' }),
  ]);
  await settle(); await settle(); await settle();
  const err = b.messages.find(m => m.t === 'error');
  assert.deepEqual(err, { t: 'error', code: 'http', detail: 'http-400 useragent mismatch @ friendships/followers' });
});

test('late validation response for a previous account is ignored', async () => {
  const b = browser(PROBE_JS, [response(200, { user: { pk: 42 } })]);
  b.document.cookie = 'ds_user_id=99';
  await settle();
  assert.deepEqual(b.messages, []);
});

test('authentication failure in totals stops before requesting follower lists', async () => {
  const b = browser(HARVEST_JS, [response(401, { message: 'login_required' })]);
  await settle();
  assert.equal(b.requests.length, 1);
  assert.equal(b.messages.at(-1).code, 'session');
  assert.equal(b.window.__igRunning, false);
});

test('security checks in totals stop the fetch instead of being swallowed', async () => {
  for (const [res, code] of [
    [response(403, { message: 'challenge_required', challenge: {} }), 'challenge'],
    [response(200, { status: 'fail', message: 'checkpoint_required' }), 'challenge'],
  ]) {
    const b = browser(HARVEST_JS, [res]);
    await settle();
    assert.equal(b.requests.length, 1);
    assert.equal(b.messages.at(-1).code, code);
  }
});

test('redirect to login does not parse HTML as follower data', async () => {
  const b = browser(HARVEST_JS, [response(200, {}, { redirected: true, url: 'https://www.instagram.com/accounts/login/?next=%2F' })]);
  await settle();
  assert.equal(b.messages.at(-1).code, 'session');
  assert.equal(b.requests.length, 1);
});

test('revocation after a partial page does not emit successful completion', async () => {
  const b = browser(HARVEST_JS, [
    response(200, { user: { follower_count: 2, following_count: 0 } }),
    response(200, { users: [{ username: 'example' }], next_max_id: 'next' }),
    response(401, { message: 'login_required' }),
  ]);
  await settle();
  assert.ok(b.messages.some(m => m.t === 'chunk'));
  assert.ok(!b.messages.some(m => m.t === 'done'));
  assert.equal(b.messages.at(-1).code, 'session');
});

test('normal complete fetch still emits both lists and done', async () => {
  const b = browser(HARVEST_JS, [
    response(200, { user: { follower_count: 1, following_count: 1 } }),
    response(200, { users: [{ username: 'follower' }] }),
    response(200, { users: [{ username: 'following' }] }),
  ]);
  await settle();
  assert.equal(b.requests.length, 3);
  assert.deepEqual(b.messages.filter(m => m.t === 'chunk').map(m => m.kind), ['followers', 'following']);
  assert.equal(b.messages.at(-1).t, 'done');
});

test('rate limit on the totals endpoint alone does not stop the list fetch', async () => {
  const b = browser(HARVEST_JS, [
    response(429, {}),
    response(200, { users: [{ username: 'follower' }] }),
    response(200, { users: [{ username: 'following' }] }),
  ]);
  await settle();
  assert.equal(b.requests.length, 3);
  assert.deepEqual(b.messages.find(m => m.t === 'totals'), { t: 'totals', followers: null, following: null });
  assert.equal(b.messages.at(-1).t, 'done');
});

test('rate limit on a list page stops the fetch and names the endpoint', async () => {
  const b = browser(HARVEST_JS, [
    response(200, { user: { follower_count: 1, following_count: 1 } }),
    response(429, {}),
  ]);
  await settle();
  assert.deepEqual(b.messages.at(-1), { t: 'error', code: 'limit', detail: 'limit @ friendships/followers' });
  assert.ok(!b.messages.some(m => m.t === 'done'));
  assert.equal(b.window.__igRunning, false);
});

test('rate limit on the login check does not block a valid cookie session', async () => {
  const b = browser(PROBE_JS, [response(429, {})]);
  await settle();
  assert.deepEqual(b.messages, [{ t: 'state', logged: true, uid: '42' }]);
});

test('duplicate start is ignored while a run is active', async () => {
  const b = browser(HARVEST_JS, [
    response(200, { user: { follower_count: 0, following_count: 0 } }),
    response(200, { users: [] }),
    response(200, { users: [] }),
  ]);
  b.window.__igRunning = true;
  b.window.__igStop = false;
  vm.runInContext(HARVEST_JS, b.context);
  await settle();
  assert.equal(b.requests.length, 3);
  assert.equal(b.messages.filter(m => m.t === 'done').length, 1);
});

test('rate limit retry keeps the same session instead of opening a new login', () => {
  const screen = connectScreen();
  screen.message(screen.web(), { t: 'state', logged: true, uid: '42' });
  screen.render();
  screen.button('connect.ready.fetchButton').props.onPress();
  screen.render();
  screen.message(screen.web(), { t: 'error', code: 'limit', detail: 'limit @ friendships/followers' });
  screen.render();
  assert.equal(screen.button('connect.error.loginAgainButton'), null);
  screen.button('connect.error.retryButton').props.onPress();
  screen.render();
  assert.equal(screen.web().props.key, 0);
  assert.ok(screen.button('connect.ready.fetchButton'));
});

test('start waits for a cancelled run and gives up visibly if it never ends', async () => {
  const b = browser('true;', []);
  b.window.__igRunning = true;
  b.window.__igStop = true;
  vm.runInContext(HARVEST_JS, b.context);
  await settle();
  assert.equal(b.requests.length, 0);
  assert.deepEqual(b.messages.at(-1), { t: 'error', code: 'unknown', detail: 'busy' });
});

test('ios account switch: window closes and the pending flag is stored before cookies are removed', async () => {
  const order = [];
  const cookies = fakeCookies();
  const clear = cookies.clearInstagramData.bind(cookies);
  cookies.clearInstagramData = () => { order.push('clear'); return clear(); };
  const screen = connectScreen(
    { onSessionClearStart: async () => { order.push('flag'); } },
    { os: 'ios', cookies },
  );
  screen.message(screen.web(), { t: 'state', logged: true, uid: '42' });
  screen.render();
  screen.button('connect.ready.switchAccount').props.onPress();
  assert.equal(cookies.calls.length, 0);
  assert.equal(screen.stops(), 1);
  screen.render();
  assert.equal(screen.web(), null);
  await settle();
  assert.deepEqual(order, ['flag', 'clear']);
  assert.ok(screen.delays.some(ms => ms >= 300));
  // başarısız silme bayrağı kapatmaz: ekran yeniden açılınca silme tekrarlanır
  cookies.calls[0].reject(new Error('fail'));
  await settle();
  screen.render();
  assert.equal(screen.cleared(), 0);
});

test('giriş penceresi yalnız Instagram/Meta sayfalarına gider', () => {
  const { girisSayfasiMi } = require('../.testbuild/lib/igLive.js');
  for (const u of [
    'about:blank',
    'https://www.instagram.com/accounts/login/',
    'https://instagram.com',
    'https://www.instagram.com/challenge/?next=/',
    'https://m.facebook.com/login.php?x=1',
    'https://accountscenter.meta.com/',
  ])
    assert.equal(girisSayfasiMi(u), true, u);
  for (const u of [
    'https://google.com/',
    'http://www.instagram.com/',
    'https://instagram.com.kotu.com/',
    'https://kotuinstagram.com/',
    'https://instagram.com@kotu.com/',
    'https://kotu.com/?u=https://instagram.com/',
    'javascript:alert(1)',
  ])
    assert.equal(girisSayfasiMi(u), false, u);
});
