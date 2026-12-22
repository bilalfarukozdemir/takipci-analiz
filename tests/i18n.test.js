// Dil dosyaları tutarlılık testi — bağımlılıksız Node (node --test).
// Her dil en.json ile aynı anahtarları, aynı {{değişkenleri}} ve aynı dizi
// uzunluklarını taşımalı; çoğul anahtarlarında o dilin CLDR kategorilerinin
// (uygulamadaki @formatjs polyfill'iyle aynı veri) hepsi ve yalnızca onlar olmalı.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'src', 'i18n');
const LANGS_TS = fs.readFileSync(path.join(DIR, 'languages.ts'), 'utf8');
const KODLAR = [...LANGS_TS.matchAll(/code: '([a-z]{2})'/g)].map((m) => m[1]);
const PLURAL = /_(zero|one|two|few|many|other)$/;
// Cümle parçaları: sözcük sırası dile göre değiştiği için bazı dillerde boş kalabilir.
const BOS_OLABILIR = new Set([
  'home.compareWith',
  'home.compareWithSuffix',
  'home.needSecondUploadPre',
  'home.needSecondUploadPost',
  'history.howItWorks.pre',
  'history.howItWorks.mid',
  'history.howItWorks.post',
]);

const oku = (kod) => JSON.parse(fs.readFileSync(path.join(DIR, `${kod}.json`), 'utf8'));

/** { 'a.b.c': değer } — diziler tek yaprak sayılır. */
function duzlestir(o, onek = '', out = {}) {
  for (const [k, v] of Object.entries(o)) {
    const yol = onek ? `${onek}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) duzlestir(v, yol, out);
    else out[yol] = v;
  }
  return out;
}

const degiskenler = (s) => [...String(s).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

/** Dizilerde de her metnin değişkenleri; nesne dizisi (adımlar, SSS) alan alan. */
function metinler(v) {
  if (Array.isArray(v)) return v.flatMap((x) => (x && typeof x === 'object' ? Object.values(x) : [x]));
  return [v];
}

async function kategoriler() {
  await import('@formatjs/intl-pluralrules/polyfill-force.js');
  const out = {};
  for (const kod of KODLAR) {
    await import(`@formatjs/intl-pluralrules/locale-data/${kod}.js`);
    out[kod] = new Intl.PluralRules(kod).resolvedOptions().pluralCategories.slice().sort();
  }
  return out;
}

const en = duzlestir(oku('en'));
const tabanlar = (duz) => new Set(Object.keys(duz).map((k) => k.replace(PLURAL, '')));
const EN_TABAN = tabanlar(en);
const COGUL_TABAN = new Set(Object.keys(en).filter((k) => PLURAL.test(k)).map((k) => k.replace(PLURAL, '')));

test('languages.ts 14 dil listeliyor ve hepsinin dosyası var', () => {
  assert.equal(KODLAR.length, 14);
  for (const kod of KODLAR) assert.ok(fs.existsSync(path.join(DIR, `${kod}.json`)), kod);
});

test('her dil aynı anahtarları, değişkenleri, dizi uzunluklarını ve çoğul biçimlerini taşıyor', async () => {
  const kat = await kategoriler();
  for (const kod of KODLAR) {
    const duz = duzlestir(oku(kod));
    const taban = tabanlar(duz);
    const eksik = [...EN_TABAN].filter((k) => !taban.has(k));
    const fazla = [...taban].filter((k) => !EN_TABAN.has(k));
    assert.deepEqual(eksik, [], `${kod}: eksik anahtar`);
    assert.deepEqual(fazla, [], `${kod}: fazla anahtar`);

    for (const [k, v] of Object.entries(duz)) {
      const t = k.replace(PLURAL, '');
      const enDeger = COGUL_TABAN.has(t) ? en[`${t}_other`] : en[k];
      if (Array.isArray(enDeger)) {
        assert.ok(Array.isArray(v), `${kod}: ${k} dizi olmalı`);
        assert.equal(v.length, enDeger.length, `${kod}: ${k} uzunluğu`);
        metinler(v).forEach((m, i) =>
          assert.deepEqual(degiskenler(m), degiskenler(metinler(enDeger)[i]), `${kod}: ${k}[${i}] değişken`)
        );
      } else {
        assert.equal(typeof v, 'string', `${kod}: ${k} metin olmalı`);
        if (!BOS_OLABILIR.has(k)) assert.ok(v.length > 0, `${kod}: ${k} boş`);
        // _one biçimi sayıyı yazmayabilir (ör. "1 hesap" yerine "bir hesap"); count dışındakiler tam olmalı
        const beklenen = degiskenler(enDeger);
        const gercek = degiskenler(v);
        if (COGUL_TABAN.has(t)) {
          assert.deepEqual(
            gercek.filter((x) => x !== 'count' && x !== 'n'),
            beklenen.filter((x) => x !== 'count' && x !== 'n'),
            `${kod}: ${k} değişken`
          );
        } else {
          assert.deepEqual(gercek, beklenen, `${kod}: ${k} değişken`);
        }
      }
    }

    for (const t of COGUL_TABAN) {
      const var_ = Object.keys(duz)
        .filter((k) => k.replace(PLURAL, '') === t && PLURAL.test(k))
        .map((k) => k.match(PLURAL)[1])
        .sort();
      assert.deepEqual(var_, kat[kod], `${kod}: ${t} çoğul biçimleri`);
    }
  }
});

test('çoğul _other biçimi sayıyı gösteriyor', () => {
  for (const kod of KODLAR) {
    const duz = duzlestir(oku(kod));
    for (const t of COGUL_TABAN) {
      const v = duz[`${t}_other`];
      assert.ok(/\{\{(count|n)\}\}/.test(v), `${kod}: ${t}_other sayıyı içermeli`);
    }
  }
});

// --- iOS üstüne yazma (`ios` nesnesi, src/i18n/iosUstune.ts) ---
const yukleUstune = () => import('../src/i18n/iosUstune.ts');
const ANDROID_ADI = /Android|Google Play|Play Store/;

/** `ios` altındaki her metin yaprağı: { yol, ust, taban }; dizide boş {} atlanır. */
function iosYapraklari(ust, taban, yol = 'ios') {
  if (typeof ust === 'string') return [{ yol, ust, taban }];
  const out = [];
  for (const [k, v] of Object.entries(ust)) {
    out.push(...iosYapraklari(v, taban == null ? undefined : taban[k], `${yol}.${k}`));
  }
  return out;
}

/** Nesne/dizi içindeki bütün metinler (anahtar yoluyla). */
function tumMetinler(o, yol = '', out = []) {
  if (typeof o === 'string') out.push([yol, o]);
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) tumMetinler(v, yol ? `${yol}.${k}` : k, out);
  return out;
}

function derinDondur(o) {
  if (o && typeof o === 'object') {
    Object.freeze(o);
    Object.values(o).forEach(derinDondur);
  }
  return o;
}

test('ios yolları tabanda var, metin ve değişkenleri tabanla aynı', () => {
  for (const kod of KODLAR) {
    const { ios, ...taban } = oku(kod);
    assert.ok(ios && typeof ios === 'object', `${kod}: ios nesnesi yok`);
    const yapraklar = iosYapraklari(ios, taban);
    assert.equal(yapraklar.length, 9, `${kod}: ios 9 metin taşımalı`);
    for (const { yol, ust, taban: t } of yapraklar) {
      assert.equal(typeof t, 'string', `${kod}: ${yol} tabanda metin değil`);
      assert.ok(ust.length > 0, `${kod}: ${yol} boş`);
      assert.deepEqual(degiskenler(ust), degiskenler(t), `${kod}: ${yol} değişken`);
      assert.doesNotMatch(ust, ANDROID_ADI, `${kod}: ${yol}`);
    }
    assert.equal(ios.help.faq.length, taban.help.faq.length, `${kod}: ios.help.faq uzunluğu`);
  }
});

test('iOS kaynağında görünen hiçbir metinde Android/Google Play geçmiyor', async () => {
  const { platformKaynagi } = await yukleUstune();
  for (const kod of KODLAR) {
    const kaynak = platformKaynagi(oku(kod), 'ios');
    assert.equal('ios' in kaynak, false, `${kod}: ios kaynakta kalmamalı`);
    for (const [yol, m] of tumMetinler(kaynak)) assert.doesNotMatch(m, ANDROID_ADI, `${kod}: ${yol}`);
  }
});

test('iOS birleştirmesi yalnız ios yollarını değiştirir, help.faq dizisini korur', async () => {
  const { platformKaynagi } = await yukleUstune();
  for (const kod of KODLAR) {
    const { ios, ...taban } = oku(kod);
    const kaynak = platformKaynagi(oku(kod), 'ios');
    const degisen = new Set(iosYapraklari(ios, taban).map((y) => y.yol.replace(/^ios\./, '')));
    const once = new Map(tumMetinler(taban));
    const sonra = new Map(tumMetinler(kaynak));
    assert.deepEqual([...sonra.keys()], [...once.keys()], `${kod}: anahtarlar aynı kalmalı`);
    for (const [yol, m] of once) {
      if (degisen.has(yol)) assert.notEqual(sonra.get(yol), m, `${kod}: ${yol} değişmeli`);
      else assert.equal(sonra.get(yol), m, `${kod}: ${yol} değişmemeli`);
    }
    assert.ok(Array.isArray(kaynak.help.faq), `${kod}: faq dizi kalmalı`);
    assert.equal(kaynak.help.faq.length, taban.help.faq.length);
    kaynak.help.faq.forEach((s, i) => assert.equal(s.q, taban.help.faq[i].q, `${kod}: faq[${i}].q`));
  }
});

test('android ve diğer platformlarda sonuç tabanın aynısı; girdi değişmez', async () => {
  const { platformKaynagi } = await yukleUstune();
  for (const kod of KODLAR) {
    const ham = JSON.stringify(oku(kod));
    const { ios: _ios, ...taban } = oku(kod);
    for (const platform of ['android', 'web']) {
      const girdi = derinDondur(oku(kod));
      const kaynak = platformKaynagi(girdi, platform);
      assert.deepEqual(kaynak, taban, `${kod}: ${platform}`);
      assert.equal('ios' in kaynak, false, `${kod}: ${platform} ios kalmamalı`);
      assert.equal(JSON.stringify(girdi), ham, `${kod}: ${platform} girdi değişti`);
    }
    // iOS'ta da girdi dondurulmuşken hata vermeden çalışmalı ve değişmemeli
    const girdi = derinDondur(oku(kod));
    platformKaynagi(girdi, 'ios');
    assert.equal(JSON.stringify(girdi), ham, `${kod}: ios girdi değişti`);
  }
});

test('ustuneYaz: dizi indeks indeks, boş {} tabanı korur, ios yoksa kimlik', async () => {
  const { ustuneYaz, platformKaynagi } = await yukleUstune();
  const taban = { a: 'x', l: [{ q: '1', a: 'A' }, { q: '2', a: 'B' }], n: { m: 'y', k: 'z' } };
  assert.deepEqual(ustuneYaz(taban, { l: [{}, { a: 'C' }], n: { k: 'w' } }), {
    a: 'x',
    l: [{ q: '1', a: 'A' }, { q: '2', a: 'C' }],
    n: { m: 'y', k: 'w' },
  });
  assert.deepEqual(platformKaynagi(taban, 'ios'), taban);
  assert.notEqual(ustuneYaz(taban, {}), taban);
});
