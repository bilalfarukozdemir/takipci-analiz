import * as StoreReview from 'expo-store-review';
import { AppState, Linking, Platform } from 'react-native';

import { magazaAdresi } from './magazaAdresi';
import { getReviewAskedAt, setReviewAskedAt } from './storage';

const ARALIK_MS = 30 * 24 * 60 * 60 * 1000;
const GECIKME_MS = 2500;
/** Pencere gerçekten açılırsa kullanıcı kapatana kadar sürer; kota dolunca hemen biter. */
const ACILDI_SAYILIR_MS = 2000;

/**
 * Başarılı bir analizden sonra mağazanın kendi puan penceresini ister.
 * Sonuç ekranı görünsün diye kısa bekler; 30 günde en fazla bir kez sorar.
 * Pencerenin gerçekten çıkıp çıkmayacağına Play / App Store kendi kotasıyla karar verir.
 */
export function puanIsteginiPlanla(): void {
  setTimeout(() => {
    puanIste().catch(() => undefined);
  }, GECIKME_MS);
}

async function puanIste(): Promise<void> {
  if (Date.now() - (await getReviewAskedAt()) < ARALIK_MS) return;
  if (!(await StoreReview.isAvailableAsync()) || !(await StoreReview.hasAction())) return;
  await setReviewAskedAt(Date.now());
  await StoreReview.requestReview();
}

/**
 * "Bizi değerlendir" dokunuşu: önce Play'in kendi puan penceresi.
 * Play kota dolunca pencereyi sessizce atlar ve bunu bildirmez; o yüzden
 * uygulama arka plana düşmediyse ve akış hemen bittiyse mağaza sayfası açılır.
 */
export async function puanVer(): Promise<void> {
  await setReviewAskedAt(Date.now()).catch(() => undefined);
  // iOS'ta requestReview hemen döner, pencere çıktı mı bildirmez: doğrudan yorum sayfası.
  if (Platform.OS === 'ios') {
    await magazayiAc();
    return;
  }
  let ayrildi = false;
  const subs = [
    AppState.addEventListener('change', (d) => {
      if (d !== 'active') ayrildi = true;
    }),
    AppState.addEventListener('blur', () => {
      ayrildi = true;
    }),
  ];
  const basla = Date.now();
  let acildi = false;
  try {
    if (await StoreReview.isAvailableAsync()) {
      await StoreReview.requestReview();
      acildi = ayrildi || Date.now() - basla >= ACILDI_SAYILIR_MS;
    }
  } catch {
    // mağazaya düş
  } finally {
    subs.forEach((s) => s.remove());
  }
  if (!acildi) await magazayiAc();
}

async function magazayiAc(): Promise<void> {
  // Apple ID yoksa iOS'ta hiçbir şey açılmaz (mağaza aramasına düşülmez).
  const adres = magazaAdresi(Platform.OS, process.env.EXPO_PUBLIC_APP_STORE_ID);
  if (!adres) return;
  try {
    await Linking.openURL(adres.birincil);
  } catch {
    await Linking.openURL(adres.yedek).catch(() => undefined);
  }
}
