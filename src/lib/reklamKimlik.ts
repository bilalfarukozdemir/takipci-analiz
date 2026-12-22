/**
 * Reklam birimi seçimi için saf yardımcı (RN bağımlılığı yok, testlenir).
 * Android davranışı eskisiyle birebir aynı: geliştirmede test birimi,
 * release'de `EXPO_PUBLIC_ADMOB_*` değeri, boşsa reklam kapalı.
 * iOS: ayrı `EXPO_PUBLIC_ADMOB_IOS_*` değişkenleri; `EXPO_PUBLIC_ADS_TEST=1`
 * yalnız iOS'ta test birimini açar; release'de test yayıncı kimliği reddedilir.
 */

/** Google'ın test yayıncı kimliği; üretimde iOS birimi bununla başlayamaz. */
export const TEST_YAYINCI = 'ca-app-pub-3940256099942544';

export interface ReklamGirdisi {
  /** `Platform.OS` */
  platform: string;
  /** `__DEV__` */
  gelistirme: boolean;
  /** `process.env.EXPO_PUBLIC_ADS_TEST` */
  testBayragi?: string;
  /** Android birimi (`EXPO_PUBLIC_ADMOB_BANNER_ID` / `_REWARDED_ID`) */
  android?: string;
  /** iOS birimi (`EXPO_PUBLIC_ADMOB_IOS_BANNER_ID` / `_REWARDED_ID`) */
  ios?: string;
  /** İlgili platformun `TestIds` değeri */
  testId: string;
}

/** Kullanılacak birim kimliğini döner; reklam kapalıysa `null`. */
export function reklamBirimiSec(g: ReklamGirdisi): string | null {
  if (g.platform === 'android') {
    return (g.gelistirme ? g.testId : g.android) || null;
  }
  if (g.platform === 'ios') {
    if (g.gelistirme || g.testBayragi === '1') return g.testId || null;
    const id = g.ios?.trim();
    if (!id || id.startsWith(TEST_YAYINCI)) return null;
    return id;
  }
  return null;
}
