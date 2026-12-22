// app.config.js + app.json + locales/ testi — düz Node (node --test).
// iOS değişkeni yokken Android yapılandırması ve eklenti çıktısı bugünküyle aynı
// kalmalı; iOS üretim derlemesi test reklam kimliğine düşmemeli.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const KOK = path.join(__dirname, '..');
const appConfig = require(path.join(KOK, 'app.config.js'));
const withLocalizedAppName = require(path.join(KOK, 'plugins', 'withLocalizedAppName.js'));
const withAds = require(path.join(KOK, 'node_modules', 'react-native-google-mobile-ads', 'app.plugin.js')).default;

const APP_JSON = JSON.parse(fs.readFileSync(path.join(KOK, 'app.json'), 'utf8'));
const KODLAR = [
  ...fs.readFileSync(path.join(KOK, 'src', 'i18n', 'languages.ts'), 'utf8').matchAll(/code: '([a-z]{2})'/g),
].map((m) => m[1]);

const ENV_ADLARI = [
  'ADMOB_ANDROID_APP_ID', 'ADMOB_IOS_APP_ID',
  'EXPO_PUBLIC_ADMOB_BANNER_ID', 'EXPO_PUBLIC_ADMOB_REWARDED_ID',
  'EXPO_PUBLIC_ADMOB_IOS_BANNER_ID', 'EXPO_PUBLIC_ADMOB_IOS_REWARDED_ID',
  'EXPO_PUBLIC_ADS_TEST', 'IOS_RELEASE', 'IOS_DISTRIBUTION', 'IOS_BUILD_NUMBER',
  'EXPO_PUBLIC_APP_STORE_ID',
];

// Biçimi doğru, test yayıncısı olmayan uydurma kimlikler
const IOS_APP = 'ca-app-pub-1111111111111111~2222222222';
const IOS_BANNER = 'ca-app-pub-1111111111111111/3333333333';
const IOS_REWARDED = 'ca-app-pub-1111111111111111/4444444444';
const AND_APP = 'ca-app-pub-5555555555555555~6666666666';
const TEST_IOS_APP = 'ca-app-pub-3940256099942544~1458002511';
const TEST_IOS_BANNER = 'ca-app-pub-3940256099942544/2934735716';
const IOS_TAM = {
  IOS_RELEASE: '1', IOS_DISTRIBUTION: 'app_store', IOS_BUILD_NUMBER: '120',
  ADMOB_IOS_APP_ID: IOS_APP, EXPO_PUBLIC_APP_STORE_ID: '1234567890',
  EXPO_PUBLIC_ADMOB_IOS_BANNER_ID: IOS_BANNER, EXPO_PUBLIC_ADMOB_IOS_REWARDED_ID: IOS_REWARDED,
};

/** app.config.js'i yalnız verilen ortam değişkenleriyle çalıştırır. */
function calistir(env = {}) {
  const eski = Object.fromEntries(ENV_ADLARI.map((k) => [k, process.env[k]]));
  for (const k of ENV_ADLARI) delete process.env[k];
  // undefined = değişken hiç yok (process.env onu "undefined" metnine çevirirdi)
  for (const [k, v] of Object.entries(env)) if (v !== undefined) process.env[k] = v;
  try {
    return appConfig({ config: structuredClone(APP_JSON.expo) });
  } finally {
    for (const [k, v] of Object.entries(eski)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const eklenti = (cfg, ad) => cfg.plugins.find((p) => (Array.isArray(p) ? p[0] : p) === ad);
const reklamAyari = (cfg) => eklenti(cfg, 'react-native-google-mobile-ads')[1];

/** Değişiklikten önceki (1.3.13) app.config çıktısının iOS dışı kısmı; sürüm alanları app.json'dan gelir. */
const BUGUNKU_ANDROID = {
  name: 'Takipci Analiz',
  slug: 'takipci-analiz',
  version: require('../app.json').expo.version,
  orientation: 'portrait',
  icon: './assets/icon.png',
  scheme: 'takipcianaliz',
  userInterfaceStyle: 'dark',
  backgroundColor: '#0A0A0F',
  primaryColor: '#E1306C',
  android: {
    package: 'com.bilal.takipcianaliz',
    versionCode: require('../app.json').expo.android.versionCode,
    adaptiveIcon: {
      backgroundColor: '#0A0A0F',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ],
  },
  web: { favicon: './assets/favicon.png' },
  plugins: [
    'expo-sqlite',
    'expo-sharing',
    ['expo-splash-screen', { backgroundColor: '#0A0A0F', image: './assets/splash-icon.png', imageWidth: 180 }],
    ['expo-localization', { supportedLocales: { android: ['en', 'tr', 'es', 'pt', 'fr', 'de', 'it', 'id', 'vi', 'hi', 'ar', 'fa', 'ja', 'ko'] } }],
    'expo-iap',
    './plugins/withLocalizedAppName',
    './plugins/withInstagramQuery',
    './plugins/withBuildTuning',
    './plugins/withReleaseSigning',
    ['react-native-google-mobile-ads', { androidAppId: 'ca-app-pub-3940256099942544~3347511713', iosAppId: TEST_IOS_APP }],
  ],
};

/** Çıktıdan iOS'a özgü alanları atar; geriye Android'i etkileyen her şey kalır. */
function iosSuz(cfg) {
  const c = structuredClone(cfg);
  delete c.ios;
  delete eklenti(c, 'expo-localization')[1].supportedLocales.ios;
  const r = reklamAyari(c);
  delete r.skAdNetworkItems;
  delete r.userTrackingUsageDescription;
  return c;
}

// ——— Android değişmedi ———

test('iOS değişkeni yokken Android yapılandırması bugünküyle aynı', () => {
  const cfg = calistir();
  assert.deepEqual(iosSuz(cfg), BUGUNKU_ANDROID);
  assert.equal(cfg.ios.buildNumber, undefined);
});

test('yalnız Android üretim değişkenleriyle hata yok, Android kimliği geçer', () => {
  const cfg = calistir({
    ADMOB_ANDROID_APP_ID: AND_APP,
    EXPO_PUBLIC_ADMOB_BANNER_ID: 'ca-app-pub-5555555555555555/1',
    EXPO_PUBLIC_ADMOB_REWARDED_ID: 'ca-app-pub-5555555555555555/2',
  });
  const beklenen = structuredClone(BUGUNKU_ANDROID);
  beklenen.plugins.at(-1)[1].androidAppId = AND_APP;
  assert.deepEqual(iosSuz(cfg), beklenen);
});

test('Android koruması aynen çalışır', () => {
  assert.throws(
    () => calistir({ EXPO_PUBLIC_ADMOB_BANNER_ID: 'ca-app-pub-5555555555555555/1' }),
    /A real ADMOB_ANDROID_APP_ID is required when enabling production ads\./
  );
});

test('supportedLocales: android ve ios dizileri languages.ts ile birebir aynı', () => {
  const { supportedLocales } = eklenti(APP_JSON.expo, 'expo-localization')[1];
  assert.deepEqual(supportedLocales.android, KODLAR);
  assert.deepEqual(supportedLocales.ios, KODLAR);
});

test('app.json kök "locales" alanı yok (Expo onu Android values-b+<kod> klasörlerine de yazar)', () => {
  assert.equal(APP_JSON.expo.locales, undefined);
});

test('withLocalizedAppName Android çıktısı bayt bayt aynı', async () => {
  const BUGUNKU_ADLAR = {
    tr: 'Takipçi Analiz', es: 'Analizar Seguidores', pt: 'Analisar Seguidores',
    fr: 'Analyse Abonnés', de: 'Follower Analyse', it: 'Analisi Follower',
    'b+id': 'Analisis Pengikut', vi: 'Phân Tích Follower', hi: 'फ़ॉलोअर विश्लेषक',
    ar: 'محلل المتابعين', fa: 'تحلیل فالوور', ja: 'フォロワー分析', ko: '팔로워 분석기',
  };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'takipci-ad-'));
  try {
    const cfg = withLocalizedAppName({ name: 'Takipci Analiz', slug: 'takipci-analiz' });
    const modRequest = {
      platform: 'android', projectRoot: tmp, platformProjectRoot: path.join(tmp, 'android'), introspect: false,
    };
    await cfg.mods.android.dangerous({ ...cfg, modResults: undefined, modRequest: { ...modRequest, modName: 'dangerous' } });
    const strings = await cfg.mods.android.strings({ ...cfg, modResults: { resources: {} }, modRequest: { ...modRequest, modName: 'strings' } });

    assert.deepEqual(strings.modResults.resources.string, [{ $: { name: 'app_name' }, _: 'Follower Analyzer' }]);
    const res = path.join(tmp, 'android', 'app/src/main/res');
    assert.deepEqual(fs.readdirSync(res).sort(), Object.keys(BUGUNKU_ADLAR).map((k) => `values-${k}`).sort());
    for (const [klasor, ad] of Object.entries(BUGUNKU_ADLAR)) {
      assert.equal(
        fs.readFileSync(path.join(res, `values-${klasor}`, 'strings.xml'), 'utf8'),
        `<resources>\n  <string name="app_name">${ad}</string>\n</resources>\n`,
        klasor
      );
    }
    // iOS adımı yalnız iOS mod'u olarak kayıtlı
    assert.equal(typeof cfg.mods.ios.xcodeproj, 'function');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ——— iOS üretim koruması (§4.6) ———

test('IOS_RELEASE + eksik iOS uygulama kimliği → hata', () => {
  const { ADMOB_IOS_APP_ID, ...env } = IOS_TAM;
  assert.throws(() => calistir(env), /ADMOB_IOS_APP_ID/);
});

test('IOS_RELEASE + test yayıncısı kimliği → hata', () => {
  assert.throws(() => calistir({ ...IOS_TAM, ADMOB_IOS_APP_ID: TEST_IOS_APP }), /ADMOB_IOS_APP_ID/);
});

test('IOS_RELEASE + biçimsiz kimlik → hata', () => {
  for (const kotu of ['ca-app-pub-1111~2222', 'ca-app-pub-1111111111111111/2222222222', ' ' + IOS_APP]) {
    assert.throws(() => calistir({ ...IOS_TAM, ADMOB_IOS_APP_ID: kotu }), /ADMOB_IOS_APP_ID/, kotu);
  }
});

test('IOS_RELEASE + eksik, test ya da biçimsiz reklam birimi → hata', () => {
  const durumlar = [
    { EXPO_PUBLIC_ADMOB_IOS_BANNER_ID: undefined },
    { EXPO_PUBLIC_ADMOB_IOS_REWARDED_ID: '' },
    { EXPO_PUBLIC_ADMOB_IOS_BANNER_ID: TEST_IOS_BANNER },
    { EXPO_PUBLIC_ADMOB_IOS_REWARDED_ID: IOS_APP },
  ];
  for (const d of durumlar) {
    assert.throws(() => calistir({ ...IOS_TAM, ...d }), /EXPO_PUBLIC_ADMOB_IOS_BANNER_ID/, JSON.stringify(d));
  }
});

test('ortak ortamdaki iOS reklam birimi Android yapılandırmasını düşürmez', () => {
  assert.doesNotThrow(() => calistir({ EXPO_PUBLIC_ADMOB_IOS_BANNER_ID: IOS_BANNER }));
});

test('IOS_RELEASE unutulursa iOS dağıtımı korumasız geçmez', () => {
  assert.throws(
    () => calistir({ ...IOS_TAM, IOS_RELEASE: undefined, EXPO_PUBLIC_ADS_TEST: '1' }), /requires IOS_RELEASE=1/);
});

test('App Store derlemesi sayısal mağaza kimliği ister; ad-hoc istemez', () => {
  for (const id of [undefined, '', 'id123456789']) {
    assert.throws(() => calistir({ ...IOS_TAM, EXPO_PUBLIC_APP_STORE_ID: id }), /EXPO_PUBLIC_APP_STORE_ID/);
  }
  assert.doesNotThrow(() => calistir({ ...IOS_TAM, IOS_DISTRIBUTION: 'adhoc', EXPO_PUBLIC_APP_STORE_ID: undefined }));
});

test('App Store derlemesinde EXPO_PUBLIC_ADS_TEST → hata; ad-hoc derlemede serbest', () => {
  assert.throws(() => calistir({ ...IOS_TAM, EXPO_PUBLIC_ADS_TEST: '1' }), /not allowed for App Store/);
  const cfg = calistir({ IOS_RELEASE: '1', IOS_DISTRIBUTION: 'adhoc', IOS_BUILD_NUMBER: '7', EXPO_PUBLIC_ADS_TEST: '1' });
  assert.equal(reklamAyari(cfg).iosAppId, TEST_IOS_APP);
});

test('IOS_RELEASE + geçersiz IOS_DISTRIBUTION ya da IOS_BUILD_NUMBER → hata', () => {
  assert.throws(() => calistir({ ...IOS_TAM, IOS_DISTRIBUTION: 'appstore' }), /IOS_DISTRIBUTION/);
  assert.throws(() => calistir({ ...IOS_TAM, IOS_BUILD_NUMBER: undefined }), /IOS_BUILD_NUMBER/);
  assert.throws(() => calistir({ ...IOS_TAM, IOS_BUILD_NUMBER: '1a' }), /IOS_BUILD_NUMBER/);
  assert.throws(() => calistir({ IOS_BUILD_NUMBER: '-3' }), /IOS_BUILD_NUMBER/);
});

test('geçerli kimliklerle Info.plist: GADApplicationIdentifier, SKAdNetwork, ATT', async () => {
  const cfg = calistir(IOS_TAM);
  assert.equal(cfg.ios.buildNumber, '120');
  assert.equal(cfg.ios.bundleIdentifier, 'com.bilal.takipcianaliz');
  const ayar = reklamAyari(cfg);
  assert.equal(ayar.iosAppId, IOS_APP);
  assert.equal(ayar.androidAppId, 'ca-app-pub-3940256099942544~3347511713');

  // eklentinin kendi iOS mod'unu çalıştır
  const sonuc = withAds({ name: 'x', slug: 'x', _internal: { projectRoot: KOK } }, ayar);
  const plist = (
    await sonuc.mods.ios.infoPlist({
      ...sonuc, modResults: {}, modRequest: { platform: 'ios', modName: 'infoPlist', projectRoot: KOK, introspect: true },
    })
  ).modResults;
  assert.equal(plist.GADApplicationIdentifier, IOS_APP);
  assert.equal(plist.NSUserTrackingUsageDescription, require(path.join(KOK, 'locales', 'en.json')).ios.NSUserTrackingUsageDescription);
  const sk = plist.SKAdNetworkItems.map((i) => i.SKAdNetworkIdentifier);
  assert.equal(sk.length, 50);
  assert.equal(new Set(sk).size, sk.length);
  assert.equal(sk[0], 'cstr6suwn9.skadnetwork');
  for (const id of sk) assert.match(id, /^[a-z0-9]{10}\.skadnetwork$/);
});

test('app.json iOS kararları', () => {
  const { ios } = APP_JSON.expo;
  assert.equal(ios.supportsTablet, false);
  assert.equal(ios.config.usesNonExemptEncryption, false);
  assert.equal(ios.infoPlist.CFBundleDisplayName, 'Follower Analyzer');
  const turler = ios.privacyManifests.NSPrivacyAccessedAPITypes.map((t) => t.NSPrivacyAccessedAPIType);
  assert.equal(new Set(turler).size, turler.length);
  for (const t of ios.privacyManifests.NSPrivacyAccessedAPITypes) {
    assert.ok(t.NSPrivacyAccessedAPITypeReasons.length > 0, t.NSPrivacyAccessedAPIType);
  }
});

// ——— locales/ ———

test('locales: 14 dil, iki anahtar, ad Android adıyla aynı, .strings için güvenli', () => {
  const { YEDEK_AD, ADLAR, IOS_DILLER, IOS_LOCALES } = withLocalizedAppName;
  assert.deepEqual([...IOS_DILLER].sort(), [...KODLAR].sort());
  const dosyalar = fs.readdirSync(path.join(KOK, 'locales')).filter((f) => f.endsWith('.json'));
  assert.deepEqual(dosyalar.sort(), KODLAR.map((k) => `${k}.json`).sort());

  for (const kod of KODLAR) {
    const d = JSON.parse(fs.readFileSync(path.join(KOK, IOS_LOCALES[kod]), 'utf8'));
    // kök düzeyde anahtar olmamalı: Expo onu Android'e de yazar
    assert.deepEqual(Object.keys(d), ['ios'], kod);
    assert.deepEqual(Object.keys(d.ios).sort(), ['CFBundleDisplayName', 'NSUserTrackingUsageDescription'], kod);
    const ad = kod === 'en' ? YEDEK_AD : ADLAR[kod === 'id' ? 'b+id' : kod];
    assert.equal(d.ios.CFBundleDisplayName, ad, kod);
    for (const metin of Object.values(d.ios)) {
      assert.ok(metin.trim().length > 0, kod);
      // Expo InfoPlist.strings'e kaçışsız yazar (Locales.js writeStringsFile)
      assert.ok(!/["\\\n\r]/.test(metin), `${kod}: tırnak/ters bölü/satır sonu var`);
      assert.ok(!/instagram/i.test(metin), `${kod}: Instagram geçiyor`);
    }
  }
});
