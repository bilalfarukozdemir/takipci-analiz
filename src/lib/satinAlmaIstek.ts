/**
 * Satın alma isteği ve mağaza sonuçlarının arayüz durumuna çevrilmesi için saf
 * yardımcılar. expo-iap'i içe aktarmaz; düz Node testinde çalışır.
 * Kod dizgeleri expo-iap 5.4.1 `ErrorCode` değerleriyle aynıdır; `iap.ts` tip
 * denetimiyle bunu sabitler.
 */

export const HATA_KODLARI = {
  iptal: 'user-cancelled',
  ertelendi: 'deferred-payment',
  bekliyor: 'pending',
} as const;

/**
 * Tek seferlik reklam kaldırma ürünü. Apple ürün kimliğini geliştirici hesabı
 * genelinde tek ister; `remove_ads` orada başka uygulamada kullanıldı.
 */
export function reklamKaldirUrunId(platform: string): string {
  return platform === 'ios' ? 'com.bilal.takipcianaliz.remove_ads' : 'remove_ads';
}

/** Tek istek iki platformu taşır: iOS `apple.sku`, Android `google.skus` okur. */
export function satinAlmaIstegi(urunId: string) {
  return {
    request: { apple: { sku: urunId }, google: { skus: [urunId] } },
    type: 'in-app' as const,
  };
}

export type HataSonucu = 'iptal' | 'bekliyor' | 'hata';

/**
 * Hata kodunu arayüz sonucuna çevirir. İptal sessizdir. Ask to Buy / ertelenen
 * ödeme yalnız iOS'ta "onay bekleniyor" sayılır; Android bugünkü gibi hata der.
 */
export function hataSonucu(kod: string | null | undefined, platform: string): HataSonucu {
  if (kod === HATA_KODLARI.iptal) return 'iptal';
  if (platform === 'ios' && (kod === HATA_KODLARI.ertelendi || kod === HATA_KODLARI.bekliyor)) {
    return 'bekliyor';
  }
  return 'hata';
}

export type GuncellemeSonucu = 'verildi' | 'bekliyor' | 'yok';

/** Güncelleme dinleyicisine gelen alım: yalnız purchased ürün verir; iOS'ta pending onay bekler. */
export function guncellemeSonucu(purchaseState: string | null | undefined, platform: string): GuncellemeSonucu {
  if (purchaseState === 'purchased') return 'verildi';
  if (platform === 'ios' && purchaseState === 'pending') return 'bekliyor';
  return 'yok';
}

export type EsitlemeSonucu = 'atlandi' | 'esitlendi' | 'iptal' | 'esitlenemedi';

/**
 * Geri yükle düğmesindeki App Store eşitlemesi (AppStore.sync, Apple Hesabı
 * girişi isteyebilir). Yalnız iOS'ta çağrılır, hiç hata atmaz: ardından gelen
 * sahiplik okuması her durumda yapılır. Kullanıcı girişi iptal ederse sessizdir.
 */
export async function esitlemeyiDene(
  platform: string,
  esitle: () => Promise<void>,
  hataLogla: (hata: unknown) => void = (hata) => console.warn('[iap] App Store eşitlemesi başarısız', hata),
): Promise<EsitlemeSonucu> {
  if (platform !== 'ios') return 'atlandi';
  try {
    await esitle();
    return 'esitlendi';
  } catch (hata) {
    const kod = (hata as { code?: unknown } | null)?.code;
    if (kod === HATA_KODLARI.iptal) return 'iptal';
    hataLogla(hata);
    return 'esitlenemedi';
  }
}
