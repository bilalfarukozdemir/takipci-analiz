import {
  ErrorCode,
  type Product,
  type Purchase,
  finishTransaction as expoFinishTransaction,
  fetchProducts,
  getAvailablePurchases as expoGetAvailablePurchases,
  getPendingTransactionsIOS,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  restorePurchases,
} from 'expo-iap';

import { HATA_KODLARI, satinAlmaIstegi } from './satinAlmaIstek';

export type { Product, Purchase };
export { ErrorCode };

// Saf modüldeki kod dizgeleri expo-iap ErrorCode değerinden saparsa tip denetimi kırılır.
HATA_KODLARI satisfies Record<string, `${ErrorCode}`>;

/**
 * `purchaseErrorListener`'ın beklediği tam parametre tipi. expo-iap 'expo-iap'
 * paketinden iki farklı `PurchaseError` tipi dışa açıyor (types.ts'teki
 * `code: ErrorCode` zorunlu sürüm ile errorMapping.ts'teki `code?: ErrorCode`
 * opsiyonel sürüm) — bunlardan yanlışını import edip tip uyuşmazlığı almamak
 * için gerçek fonksiyon imzasından türetiyoruz.
 */
export type PurchaseError = Parameters<Parameters<typeof purchaseErrorListener>[0]>[0];

/**
 * expo-iap sarmalayıcısı. Android'de Google Play Billing, iOS'ta StoreKit
 * üzerinden tek seferlik reklam kaldırma ürününü yönetir; abonelik yoktur.
 */

/** Mağaza bağlantısını açar. Başka bir IAP çağrısından önce bir kez çağrılmalı. */
export async function baglan(): Promise<boolean> {
  return initConnection();
}

/** Verilen ürün ID listesi için mağazadan fiyat/başlık bilgisini çeker. */
export async function urunleriGetir(idListesi: string[]): Promise<Product[]> {
  const sonuc = await fetchProducts({ skus: idListesi, type: 'in-app' });
  return Array.isArray(sonuc) ? (sonuc as Product[]) : [];
}

/**
 * Kullanıcının sahip olduğu tüketilmeyen ürünleri (ör. reklamları kaldır) sorgular.
 * iOS'ta yalnız etkin haklar gelir; Apple Hesabı girişi istemez.
 */
export async function satinAlmalariGetir(): Promise<Purchase[]> {
  return expoGetAvailablePurchases();
}

/** iOS: StoreKit kuyruğunda bitirilmemiş işlemler (açılışta yarım kalanlar). */
export async function bitmemisIslemleriGetir(): Promise<Purchase[]> {
  return getPendingTransactionsIOS();
}

/**
 * iOS: App Store ile eşitler (AppStore.sync). Apple Hesabı girişi isteyebilir;
 * yalnız "Geri yükle" düğmesinden çağrılır, açılışta asla.
 */
export async function magazaylaEsitle(): Promise<void> {
  await restorePurchases();
}

/**
 * Satın alma akışını başlatır. Sonuç `satinAlmaGuncellendiDinle` /
 * `satinAlmaHatasiDinle` üzerinden event olarak gelir. iOS'ta mağaza alımı
 * ayrıca dönüş değeriyle de verebilir; o yüzden tek alım varsa döndürülür.
 */
export async function satinAlmayiBaslat(urunId: string): Promise<Purchase | null> {
  const sonuc = await requestPurchase(satinAlmaIstegi(urunId));
  if (Array.isArray(sonuc)) return sonuc[0] ?? null;
  return sonuc ?? null;
}

/**
 * Satın almayı tamamlar. Reklam kaldırma gibi tek seferlik haklar
 * tüketilmeden mağazada sahipli kalır.
 */
export async function satinAlmayiTamamla(purchase: Purchase, tuketilebilir: boolean): Promise<void> {
  await expoFinishTransaction({ purchase, isConsumable: tuketilebilir });
}

export function satinAlmaGuncellendiDinle(dinleyici: (purchase: Purchase) => void) {
  return purchaseUpdatedListener(dinleyici);
}

export function satinAlmaHatasiDinle(dinleyici: (hata: PurchaseError) => void) {
  return purchaseErrorListener(dinleyici);
}
