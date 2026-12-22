const TEST_ANDROID_APP_ID = 'ca-app-pub-3940256099942544~3347511713';
const TEST_IOS_APP_ID = 'ca-app-pub-3940256099942544~1458002511';

// iOS üretim koruması (bkz. tests/appConfig.test.js)
const TEST_PUB = 'ca-app-pub-3940256099942544';
const APP_ID_RE = /^ca-app-pub-\d{16}~\d{10}$/;
const UNIT_RE = /^ca-app-pub-\d{16}\/\d{10}$/;
const BUILD_RE = /^\d+(\.\d+){0,2}$/;
const DAGITIMLAR = ['adhoc', 'app_store'];

// ATT metninin İngilizce tabanı; diğer diller locales/<kod>.json → InfoPlist.strings
const ATT_METNI = require('./locales/en.json').ios.NSUserTrackingUsageDescription;

// Google'ın resmî listesi: developers.google.com/admob/ios/3p-skadnetworks (güncelleme: 2026-01-30)
const SK_AD_NETWORKS = [
  'cstr6suwn9', '4fzdc2evr5', '2fnua5tdw4', 'ydx93a7ass', 'p78axxw29g',
  'v72qych5uu', 'ludvb6z3bs', 'cp8zw746q7', '3sh42y64q3', 'c6k4g5qg8m',
  's39g8k73mm', 'wg4vff78zm', '3qy4746246', 'f38h382jlk', 'hs6bdukanm',
  'mlmmfzh3r3', 'v4nxqhlyqp', 'wzmmz9fp6w', 'su67r6k2v3', 'yclnxrl5pm',
  't38b2kh725', '7ug5zh24hu', 'gta9lk7p23', 'vutu7akeur', 'y5ghdn5j9k',
  'v9wttpbfk9', 'n38lu8286q', '47vhws6wlr', 'kbd757ywx3', '9t245vhmpl',
  'a2p9lx4jpn', '22mmun2rn5', '44jx6755aq', 'k674qkevps', '4468km3ulz',
  '2u9pt9hc89', '8s468mfl3y', 'klf5c3l5u5', 'ppxm28t8ap', 'kbmxgpxpgc',
  'uw77j35x4d', '578prtvx9j', '4dzt52r2t5', 'tl55sbb4fm', 'c3frkrj4fj',
  'e5fvkxwrpn', '8c4e2ghe7u', '3rd42ekr43', '97r2b46745', '3qcr597p9d',
].map((id) => `${id}.skadnetwork`);

const gercekBirim = (u) => !!u && UNIT_RE.test(u) && !u.startsWith(TEST_PUB);

/** IOS_RELEASE / IOS_DISTRIBUTION yalnız iOS iş akışında set edilir; Android derlemesinde bu kurallar devreye girmez. */
function iosKorumasi(env) {
  const iosRelease = env.IOS_RELEASE === '1';
  const adsTest = env.EXPO_PUBLIC_ADS_TEST === '1';
  const iosUnits = [env.EXPO_PUBLIC_ADMOB_IOS_BANNER_ID, env.EXPO_PUBLIC_ADMOB_IOS_REWARDED_ID];
  const iosAppIdEnv = env.ADMOB_IOS_APP_ID;

  // IOS_RELEASE unutulursa aşağıdaki korumalar sessizce atlanmasın
  if (!iosRelease) {
    if (env.IOS_DISTRIBUTION) throw new Error('IOS_DISTRIBUTION requires IOS_RELEASE=1.');
    return;
  }

  // 1) Üretim iOS derlemesinde gerçek uygulama kimliği şart
  if (
    !adsTest &&
    (!iosAppIdEnv || iosAppIdEnv.startsWith(TEST_PUB) || !APP_ID_RE.test(iosAppIdEnv))
  ) {
    throw new Error('A real ADMOB_IOS_APP_ID (ca-app-pub-<16 digits>~<10 digits>) is required for iOS production ads.');
  }

  // dağıtım türü yazım hatasıyla 3. kuralı atlatmasın
  if (!DAGITIMLAR.includes(env.IOS_DISTRIBUTION)) {
    throw new Error(`IOS_DISTRIBUTION must be one of ${DAGITIMLAR.join(', ')} when IOS_RELEASE=1.`);
  }
  // 2) Üretim iOS derlemesinde her iki birim de gerçek ve biçimi doğru olmalı
  if (!adsTest && !iosUnits.every(gercekBirim)) {
    throw new Error('Real EXPO_PUBLIC_ADMOB_IOS_BANNER_ID and EXPO_PUBLIC_ADMOB_IOS_REWARDED_ID are required when IOS_RELEASE=1.');
  }
  // 3) Test bayrağı App Store derlemesinde yasak
  if (adsTest && env.IOS_DISTRIBUTION === 'app_store') {
    throw new Error('EXPO_PUBLIC_ADS_TEST=1 is not allowed for App Store builds.');
  }
  // Kimlik yoksa "Bizi değerlendir" hiçbir şey açmaz
  if (env.IOS_DISTRIBUTION === 'app_store' && !/^\d{6,}$/.test(env.EXPO_PUBLIC_APP_STORE_ID || '')) {
    throw new Error('A numeric EXPO_PUBLIC_APP_STORE_ID is required for App Store builds.');
  }
  // App Store Connect her yüklemede yeni CFBundleVersion ister
  if (!BUILD_RE.test(env.IOS_BUILD_NUMBER || '')) {
    throw new Error('IOS_BUILD_NUMBER (e.g. 120) is required when IOS_RELEASE=1.');
  }
}

module.exports = ({ config }) => {
  const androidAppId = process.env.ADMOB_ANDROID_APP_ID || TEST_ANDROID_APP_ID;
  const iosAppId = process.env.ADMOB_IOS_APP_ID || TEST_IOS_APP_ID;

  if (
    (process.env.EXPO_PUBLIC_ADMOB_BANNER_ID || process.env.EXPO_PUBLIC_ADMOB_REWARDED_ID) &&
    !process.env.ADMOB_ANDROID_APP_ID
  ) {
    throw new Error('A real ADMOB_ANDROID_APP_ID is required when enabling production ads.');
  }

  iosKorumasi(process.env);

  const buildNumber = process.env.IOS_BUILD_NUMBER;
  if (buildNumber && !BUILD_RE.test(buildNumber)) {
    throw new Error(`Invalid IOS_BUILD_NUMBER: ${buildNumber}`);
  }

  return {
    ...config,
    // değişken yoksa ios bölümü app.json'daki gibi kalır
    ...(buildNumber ? { ios: { ...config.ios, buildNumber } } : {}),
    plugins: [
      ...(config.plugins || []),
      [
        'react-native-google-mobile-ads',
        {
          androidAppId,
          iosAppId,
          skAdNetworkItems: SK_AD_NETWORKS,
          userTrackingUsageDescription: ATT_METNI,
        },
      ],
    ],
  };
};
