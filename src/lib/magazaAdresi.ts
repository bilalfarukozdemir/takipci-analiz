/**
 * "Bizi değerlendir" için mağaza adresleri (saf, testlenir).
 * Android: Play adresleri eskisiyle aynı. iOS: App Store "yorum yaz" sayfası;
 * Apple ID (`EXPO_PUBLIC_APP_STORE_ID`) yoksa ya da sayı değilse `null`.
 */

export const PAKET = 'com.bilal.takipcianaliz';

export interface MagazaAdresi {
  /** Önce denenen adres (mağaza uygulaması). */
  birincil: string;
  /** Birincil açılamazsa tarayıcı adresi. */
  yedek: string;
}

export function magazaAdresi(platform: string, appStoreId?: string): MagazaAdresi | null {
  if (platform === 'ios') {
    const id = appStoreId?.trim();
    if (!id || !/^\d+$/.test(id)) return null;
    return {
      birincil: `itms-apps://apps.apple.com/app/id${id}?action=write-review`,
      yedek: `https://apps.apple.com/app/id${id}?action=write-review`,
    };
  }
  return {
    birincil: `market://details?id=${PAKET}`,
    yedek: `https://play.google.com/store/apps/details?id=${PAKET}`,
  };
}
