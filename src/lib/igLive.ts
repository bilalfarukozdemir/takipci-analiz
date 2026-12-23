/**
 * Instagram oturumuyla canlı liste çekme.
 *
 * Kod Instagram sayfasının *içinde* çalışır: WebView'e enjekte edilen script,
 * kullanıcının kendi oturum çerezleriyle Instagram'ın web arayüzünün kullandığı
 * uçlara istek atar ve sonucu React tarafına yollar. Şifre hiçbir zaman
 * uygulamaya girilmez; giriş Instagram'ın kendi sayfasında yapılır ve çerezler
 * WebView'in dışına çıkarılmaz.
 *
 * Not: Bu yöntem Instagram'ın kullanım şartlarına aykırıdır ve çok hızlı
 * istek atılırsa hesaba geçici işlem engeli gelebilir. Bu yüzden istekler
 * aralıklı ve rastgele gecikmelerle atılır.
 */

/** Instagram web arayüzünün kendi uygulama kimliği. */
const APP_ID = '936619743392459';

/** Sayfa başına çekilen hesap sayısı. */
const PAGE = 50;

export type LiveKind = 'followers' | 'following';

export type LiveMessage =
  | { t: 'state'; logged: boolean; uid: string; username?: string }
  | { t: 'totals'; followers: number | null; following: number | null }
  | { t: 'chunk'; kind: LiveKind; users: { u: string; n?: string; p?: string }[] }
  | { t: 'progress'; kind: LiveKind; count: number; total: number | null }
  | { t: 'done' }
  | { t: 'error'; code: 'session' | 'challenge' | 'limit' | 'http' | 'cancel' | 'unknown'; detail?: string };

// Both scripts must interpret Instagram's authentication responses identically.
const REQUEST_JS = `
  var authPath = function(url){
    var path = String(url || '').split('?')[0];
    if (/\\/(challenge|checkpoint)(\\/|$)/i.test(path)) return 'challenge';
    if (/\\/accounts\\/login(\\/|$)/i.test(path)) return 'session';
    return '';
  };
  // Errors remember which endpoint failed so the screen can show it for diagnosis.
  var fail = function(code, url){
    var e = new Error(code);
    e.where = String(url || '').split('?')[0].split('/').filter(function(x){
      return x && x !== 'api' && x !== 'v1' && isNaN(+x);
    }).join('/');
    return e;
  };
  var jget = function(url){
    return fetch(url, { headers: headers, credentials: 'include' }).then(function(res){
      var redirectedAuth = res.redirected && authPath(res.url);
      if (redirectedAuth) throw fail(redirectedAuth, url);
      if (res.status === 429) throw fail('limit', url);
      return res.json().catch(function(){
        if (res.status === 401) throw fail('session', url);
        if (res.status === 403) throw fail('challenge', url);
        throw fail('http-' + res.status, url);
      }).then(function(j){
        var message = String((j && j.message) || '');
        if (j && (j.challenge || j.checkpoint_url) || /challenge_required|checkpoint_required|consent_required/i.test(message)) {
          throw fail('challenge', url);
        }
        if (res.status === 401 || /login_required|not logged in/i.test(message)) throw fail('session', url);
        if (res.status === 403) throw fail('challenge', url);
        if (!res.ok || j && j.status === 'fail') throw fail('http-' + res.status + (message ? ' ' + message.slice(0, 80) : ''), url);
        return j;
      });
    });
  };
`;

/**
 * Her sayfa yüklendiğinde çalışır: oturum durumunu bildirir.
 * Instagram tek sayfa uygulaması olduğu için çerezi periyodik de yoklar.
 */
export const PROBE_JS = `
(function(){
  if (window.__igProbe) { return; }
  window.__igProbe = true;
  var ck = function(k){
    var m = document.cookie.match(new RegExp('(^|; )' + k + '=([^;]*)'));
    return m ? decodeURIComponent(m[2]) : '';
  };
  var post = function(m){
    try { window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch (e) {}
  };
  var last = null;
  var checked = null;
  var pending = false;
  var headers = { 'x-ig-app-id': '${APP_ID}', 'x-requested-with': 'XMLHttpRequest' };
  ${REQUEST_JS}
  var tick = function(){
    var uid = ck('ds_user_id');
    var pathError = authPath(window.location.pathname);
    if (pathError === 'challenge') {
      if (last !== 'challenge') { last = 'challenge'; post({ t: 'error', code: 'challenge' }); }
      return;
    }
    if (!uid || pathError === 'session') {
      checked = null;
      if (last !== '0') { last = '0'; post({ t: 'state', logged: false, uid: '' }); }
      return;
    }
    // A stale ds_user_id is not proof of authentication. Check once per account/page,
    // never repeatedly poll the API while a security check or login is required.
    if (pending || checked === uid) return;
    checked = uid;
    pending = true;
    headers['x-csrftoken'] = ck('csrftoken');
    var accept = function(name){
      last = '1:' + uid;
      var m = { t: 'state', logged: true, uid: uid };
      if (name) { m.username = String(name); }
      post(m);
    };
    jget('/api/v1/accounts/current_user/?edit=true').then(function(j){
      if (uid !== ck('ds_user_id') || authPath(window.location.pathname)) return;
      if (j && j.user && String(j.user.pk) !== uid) throw new Error('session');
      accept(j && j.user && j.user.username);
    }).catch(function(e){
      if (uid !== ck('ds_user_id') || authPath(window.location.pathname)) return;
      var code = String((e && e.message) || e);
      if (code === 'session' || code === 'challenge') {
        post({ t: 'error', code: code });
        return;
      }
      // This check is only a guard against stale cookies. If Instagram answers it in an
      // unexpected way or rate-limits this single endpoint, do not block login; the list
      // fetch reports its own real error.
      accept();
    }).then(function(){ pending = false; });
  };
  tick();
  setInterval(tick, 1000);
})();
true;
`;

/** Listeleri çeken asıl script. */
export const HARVEST_JS = `
(function(){
  var post = function(m){
    try { window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch (e) {}
  };
  // A run that is still being cancelled (e.g. after a timeout) ends within a few seconds;
  // retrying in the same session waits for it instead of being silently ignored.
  // A duplicate start while a run is active is ignored.
  var tries = 0;
  var wait = function(){
    if (!window.__igRunning) { begin(); return; }
    if (!window.__igStop) { return; }
    tries += 1;
    if (tries > 60) { post({ t: 'error', code: 'unknown', detail: 'busy' }); return; }
    setTimeout(wait, 500);
  };
  var begin = function(){
  window.__igRunning = true;
  window.__igStop = false;
  var ck = function(k){
    var m = document.cookie.match(new RegExp('(^|; )' + k + '=([^;]*)'));
    return m ? decodeURIComponent(m[2]) : '';
  };
  var sleep = function(ms){ return new Promise(function(r){ setTimeout(r, ms); }); };
  var rnd = function(a, b){ return a + Math.floor(Math.random() * (b - a)); };

  var uid = ck('ds_user_id');
  if (!uid) {
    post({ t: 'error', code: 'session' });
    window.__igRunning = false;
    return;
  }

  var headers = {
    'x-ig-app-id': '${APP_ID}',
    'x-csrftoken': ck('csrftoken'),
    'x-requested-with': 'XMLHttpRequest'
  };

  ${REQUEST_JS}

  var totals = function(){
    return jget('/api/v1/users/' + uid + '/info/').then(function(j){
      var u = (j && j.user) || {};
      return {
        followers: typeof u.follower_count === 'number' ? u.follower_count : null,
        following: typeof u.following_count === 'number' ? u.following_count : null
      };
    }).catch(function(e){
      // Totals are only shown as "x / total". Instagram often rate-limits this endpoint on
      // its own; that must not stop the list fetch. Authentication problems still do.
      if (e.message === 'session' || e.message === 'challenge') throw e;
      return { followers: null, following: null };
    });
  };

  var harvest = function(kind, total){
    var seen = 0;
    var maxId = '';
    var pages = 0;
    var step = function(){
      if (window.__igStop) { throw new Error('cancel'); }
      var url = '/api/v1/friendships/' + uid + '/' + kind + '/?count=${PAGE}'
        + (maxId ? '&max_id=' + encodeURIComponent(maxId) : '');
      return jget(url).then(function(j){
        var list = j && j.users ? j.users : [];
        var users = [];
        for (var i = 0; i < list.length; i++) {
          var x = list[i];
          if (!x || !x.username) { continue; }
          var o = { u: String(x.username) };
          if (x.full_name && x.full_name !== x.username) { o.n = String(x.full_name); }
          var pic = x.profile_pic_url || x.profile_pic_url_hd;
          if (pic) { o.p = String(pic); }
          users.push(o);
        }
        seen += users.length;
        pages += 1;
        post({ t: 'chunk', kind: kind, users: users });
        post({ t: 'progress', kind: kind, count: seen, total: total });
        maxId = j && j.next_max_id ? String(j.next_max_id) : '';
        if (!maxId || users.length === 0) { return; }
        var wait = rnd(1200, 2300);
        if (pages % 8 === 0) { wait += rnd(3000, 5500); }
        return sleep(wait).then(step);
      });
    };
    return Promise.resolve().then(step);
  };

  totals().then(function(t){
    post({ t: 'totals', followers: t.followers, following: t.following });
    return harvest('followers', t.followers).then(function(){
      return sleep(rnd(2000, 3500));
    }).then(function(){
      return harvest('following', t.following);
    });
  }).then(function(){
    post({ t: 'done' });
  }).catch(function(e){
    var m = String((e && e.message) || e);
    var code = 'unknown';
    if (m === 'session') { code = 'session'; }
    else if (m === 'challenge') { code = 'challenge'; }
    else if (m === 'limit') { code = 'limit'; }
    else if (m === 'cancel') { code = 'cancel'; }
    else if (m.indexOf('http-') === 0) { code = 'http'; }
    post({ t: 'error', code: code, detail: m + (e && e.where ? ' @ ' + e.where : '') });
  }).then(function(){
    window.__igRunning = false;
  });
  };
  wait();
})();
true;
`;

export const STOP_JS = 'window.__igStop = true; true;';

export const LOGIN_URL = 'https://www.instagram.com/accounts/login/';

const GIRIS_ALANLARI = ['instagram.com', 'facebook.com', 'meta.com', 'fb.com'];

/** Giriş penceresi yalnız Instagram/Meta sayfalarında gezebilir; genel tarayıcıya dönüşmez. */
export function girisSayfasiMi(url: string): boolean {
  if (url === 'about:blank') return true;
  const m = /^https:\/\/([a-z0-9.-]+)(?::443)?(?:[/?#]|$)/i.exec(url);
  if (!m) return false;
  const host = m[1].toLowerCase();
  return GIRIS_ALANLARI.some((d) => host === d || host.endsWith(`.${d}`));
}

export function parseMessage(raw: string): LiveMessage | null {
  try {
    const m = JSON.parse(raw);
    return m && typeof m.t === 'string' ? (m as LiveMessage) : null;
  } catch {
    return null;
  }
}
