/**
 * Satın alma onayı (acknowledge) ve sahiplik kararı için saf yardımcılar.
 * Google Play, 3 gün içinde onaylanmayan/tüketilmeyen alımı otomatik iade eder.
 * Alan adları expo-iap 5.4.1 `PurchaseAndroid` / `PurchaseIOS` tiplerinden:
 * `purchaseState` ('purchased' | 'pending' | 'unknown'), `isAcknowledgedAndroid`,
 * `productId`, `transactionId`, `revocationDateIOS`.
 *
 * iOS'ta acknowledge yok; karşılığı `finishTransaction` (transaction.finish()).
 * Bitirilmeyen işlem her açılışta yeniden teslim edilir, iade edilmez. Bu yüzden
 * iOS'ta bitirme yalnız güncelleme dinleyicisinde ve açılıştaki yarım kalan
 * işlem taramasında, işlem başına bir kez yapılır; sahiplik taraması bitirmez.
 */

export interface OnayAdayi {
  id?: string | null;
  transactionId?: string | null;
  productId?: string | null;
  purchaseState?: string | null;
  isAcknowledgedAndroid?: boolean | null;
  revocationDateIOS?: number | null;
}

/** iOS: iade/iptal edilen işlem de güncelleme olarak gelir; yeni alım sayılmaz. */
export function iadeEdildiMi(s: OnayAdayi): boolean {
  return s.revocationDateIOS != null;
}

/**
 * Sahiplik yalnızca mağazanın PURCHASED bildirdiği alımdan gelir (PENDING ürün
 * vermez). iOS'ta iade/iptal tarihi taşıyan işlem sahiplik vermez.
 */
export function sahiplikVarMi(satinAlmalar: readonly OnayAdayi[], urunId: string): boolean {
  return satinAlmalar.some(
    (s) => s.productId === urunId && s.purchaseState === 'purchased' && !iadeEdildiMi(s),
  );
}

/**
 * Onaylanmamış PURCHASED alımları onaylar. Hata sessizce yutulmaz: loglanır ve
 * sonraki taramada (açılış / ön plana dönüş) yeniden denenir. Başarılı sayıyı döner.
 */
export async function onaylanmamislariOnayla<T extends OnayAdayi>(
  satinAlmalar: readonly T[],
  urunId: string,
  onayla: (satinAlma: T) => Promise<void>,
  hataLogla: (hata: unknown) => void = (hata) => console.warn('[iap] onay başarısız, sonra denenecek', hata),
): Promise<number> {
  let basarili = 0;
  for (const s of satinAlmalar) {
    if (s.productId !== urunId || s.purchaseState !== 'purchased') continue;
    if (s.isAcknowledgedAndroid === true) continue;
    try {
      await onayla(s);
      basarili += 1;
    } catch (hata) {
      hataLogla(hata);
    }
  }
  return basarili;
}

/**
 * Sahiplik okumasının reklamsız duruma etkisi; null = duruma dokunma.
 * iOS'ta okuma sürerken yeni alım/iade bildirimi geldiyse okuma eskidir. Ön plan
 * taraması Android'de yalnız açar (bugünkü davranış), iOS'ta iadeyi de düşürür.
 */
export function okunanSahiplik(
  platform: string,
  kaynak: 'yukleme' | 'on-plan',
  sahip: boolean,
  okumaGuncel: boolean,
): boolean | null {
  if (platform === 'ios') return okumaGuncel ? sahip : null;
  if (kaynak === 'on-plan' && !sahip) return null;
  return sahip;
}

/**
 * Sahiplik taramasındaki onay. Android'de bugünkü `onaylanmamislariOnayla`;
 * iOS'ta tarama hiçbir işlemi bitirmez.
 */
export async function taramadaOnayla<T extends OnayAdayi>(
  platform: string,
  satinAlmalar: readonly T[],
  urunId: string,
  onayla: (satinAlma: T) => Promise<void>,
  hataLogla?: (hata: unknown) => void,
): Promise<number> {
  if (platform === 'ios') return 0;
  return onaylanmamislariOnayla(satinAlmalar, urunId, onayla, hataLogla);
}

function islemAnahtari(s: OnayAdayi): string | null {
  return s.transactionId || s.id || null;
}

/**
 * İşlemi bitirme işini üstlenir: aynı işlem için ikinci çağrı false döner.
 * Kimliksiz işlem ayırt edilemez, her seferinde true döner.
 */
export function bitirmeyiUstlen(bitirilenler: Set<string>, s: OnayAdayi): boolean {
  const anahtar = islemAnahtari(s);
  if (anahtar === null) return true;
  if (bitirilenler.has(anahtar)) return false;
  bitirilenler.add(anahtar);
  return true;
}

/** Bitirme başarısız olduysa işlemi bırakır; sonraki teslimde yeniden denenir. */
export function bitirmeyiBirak(bitirilenler: Set<string>, s: OnayAdayi): void {
  const anahtar = islemAnahtari(s);
  if (anahtar !== null) bitirilenler.delete(anahtar);
}

/**
 * iOS açılışı: yarım kalmış (bitirilmemiş) PURCHASED işlemleri bir kez bitirir.
 * Girdi yalnız bitmemiş işlem kuyruğudur, sahipli alımların tamamı değildir.
 */
export async function yarimKalanlariBitir<T extends OnayAdayi>(
  bitmemisler: readonly T[],
  urunId: string,
  bitir: (satinAlma: T) => Promise<void>,
  bitirilenler: Set<string>,
  hataLogla: (hata: unknown) => void = (hata) => console.warn('[iap] yarım kalan işlem bitirilemedi', hata),
): Promise<number> {
  let basarili = 0;
  for (const s of bitmemisler) {
    if (s.productId !== urunId || s.purchaseState !== 'purchased') continue;
    if (!bitirmeyiUstlen(bitirilenler, s)) continue;
    try {
      await bitir(s);
      basarili += 1;
    } catch (hata) {
      bitirmeyiBirak(bitirilenler, s);
      hataLogla(hata);
    }
  }
  return basarili;
}

/** Ön plana dönüşlerde taramayı en çok `aralikMs`'de bir yapmak için. */
export function taramaZamaniGeldiMi(simdi: number, sonTarama: number, aralikMs = 60_000): boolean {
  return sonTarama === 0 || simdi - sonTarama >= aralikMs;
}
