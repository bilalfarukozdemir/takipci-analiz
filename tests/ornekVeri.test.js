// Örnek veri modu: iki görüntü geçerli, gerçek analyze beklenen sayıları verir, adlar kurgusal, Android'de kapalı.
// analyze için önce `npm run pretest` (.testbuild) gerekir.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { analyze } = require('../.testbuild/lib/analyze.js');

const yukle = () => import('../src/lib/ornekVeri.ts');
const yukleTipler = () => import('../src/types.ts');

const SIMDI = Date.UTC(2026, 11, 23, 12, 0, 0);
/** Instagram kullanıcı adında izin verilen karakterler. */
const IG_ADI = /^[A-Za-z0-9._]{1,30}$/;

test('Android ve diğer platformlarda mod kapalı, yalnız iOS açık', async () => {
  const { ornekModAcik } = await yukle();
  assert.equal(ornekModAcik('android'), false);
  assert.equal(ornekModAcik('web'), false);
  assert.equal(ornekModAcik('windows'), false);
  assert.equal(ornekModAcik('ios'), true);
});

test('iki görüntü geçerli SnapshotData: bütün kovalar, tekrar yok, zamanlar görüntüden önce', async () => {
  const { ornekGoruntuler } = await yukle();
  const { EMPTY_DATA } = await yukleTipler();
  const g = ornekGoruntuler(SIMDI);
  assert.ok(g.oncekiZaman < g.simdikiZaman);
  assert.equal(g.simdikiZaman, SIMDI);
  for (const [ad, veri, zaman] of [['onceki', g.onceki, g.oncekiZaman], ['simdiki', g.simdiki, g.simdikiZaman]]) {
    assert.deepEqual(Object.keys(veri).sort(), Object.keys(EMPTY_DATA()).sort(), ad);
    for (const [kova, liste] of Object.entries(veri)) {
      assert.ok(Array.isArray(liste), `${ad}.${kova}`);
      const adlar = liste.map((x) => x.u.toLowerCase());
      assert.equal(new Set(adlar).size, adlar.length, `${ad}.${kova} tekrar içeriyor`);
      for (const x of liste) {
        assert.equal(typeof x.u, 'string');
        assert.ok(x.u.length > 0);
        assert.ok(Number.isInteger(x.t), `${ad}.${kova}.${x.u} zaman`);
        assert.ok(x.t * 1000 <= zaman, `${ad}.${kova}.${x.u} görüntüden sonra`);
        // Profil fotoğrafı adresi yok: ağdan hiçbir şey istenmez.
        assert.equal(x.p, undefined);
      }
    }
  }
});

test('gerçek analyze 14 kategorinin hepsini beklenen sayılarla doldurur', async () => {
  const { ornekGoruntuler } = await yukle();
  const g = ornekGoruntuler(SIMDI);
  const a = analyze(g.simdiki, g.onceki);
  const sayilar = Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v.length]));
  assert.deepEqual(sayilar, {
    notFollowingBack: 11,
    fans: 10,
    mutual: 18,
    lostFollowers: 3,
    newFollowers: 4,
    stoppedFollowing: 2,
    startedFollowing: 3,
    pendingSent: 2,
    requestsReceived: 2,
    recentlyUnfollowed: 2,
    closeFriends: 3,
    blocked: 1,
    followers: 28,
    following: 29,
  });
  // Takipten çıkanlar hâlâ senin takip ettiklerin: "geri takip etmeyenler"de de görünür.
  for (const u of a.lostFollowers) assert.ok(a.notFollowingBack.some((x) => x.u === u.u), u.u);
  // Senin bıraktıkların "son takipten çıkardıkların" ile aynı kişiler.
  assert.deepEqual(a.recentlyUnfollowed.map((x) => x.u), a.stoppedFollowing.map((x) => x.u));
});

test('adlar kurgusal: Instagram kullanıcı adı olamaz, hepsi demo- ile başlar, tekrarsız', async () => {
  const { ornekGoruntuler, ORNEK_ON_EK } = await yukle();
  const g = ornekGoruntuler(SIMDI);
  const hepsi = new Set();
  for (const veri of [g.onceki, g.simdiki]) {
    for (const liste of Object.values(veri)) for (const x of liste) hepsi.add(x.u);
  }
  assert.ok(hepsi.size >= 40, String(hepsi.size));
  for (const u of hepsi) {
    assert.ok(u.startsWith(ORNEK_ON_EK), u);
    assert.ok(u.includes('-'), u);
    assert.equal(IG_ADI.test(u), false, `${u} gerçek bir Instagram adı olabilir`);
  }
});

test('oturum: iki kayıt, yeni en başta, karşılaştırma seçili, sayılar veriyle aynı', async () => {
  const { ornekOturum, ORNEK_ID } = await yukle();
  const o = ornekOturum(SIMDI, 'Örnek veri');
  assert.deepEqual(o.metas.map((m) => m.id), [ORNEK_ID.simdiki, ORNEK_ID.onceki]);
  assert.equal(o.currentId, ORNEK_ID.simdiki);
  assert.equal(o.prevId, ORNEK_ID.onceki);
  assert.ok(o.metas[0].createdAt > o.metas[1].createdAt);
  for (const m of o.metas) {
    assert.equal(m.source, 'Örnek veri');
    assert.equal(m.followers, o.veri[m.id].followers.length);
    assert.equal(m.following, o.veri[m.id].following.length);
  }
  // Her çağrı yeni nesne verir; bellekteki örnek değişse de bir sonraki giriş temiz başlar.
  const o2 = ornekOturum(SIMDI, 'x');
  assert.notEqual(o2.veri[ORNEK_ID.simdiki], o.veri[ORNEK_ID.simdiki]);
});

test('modül saf: yalnız tip içe aktarır (depolama, ağ, yerel modül yok)', () => {
  const kaynak = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'ornekVeri.ts'), 'utf8');
  const iceAktarmalar = kaynak.split('\n').filter((s) => /^\s*import\b/.test(s));
  assert.ok(iceAktarmalar.length > 0);
  for (const s of iceAktarmalar) assert.match(s, /^import type /, s);
  assert.doesNotMatch(kaynak, /\brequire\(|\bimport\(|fetch\(|Storage|AsyncStorage/);
});
