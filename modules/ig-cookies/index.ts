import { requireOptionalNativeModule } from 'expo';

type IgCookiesNative = { clearInstagramData(): Promise<void> };

/**
 * Kalıcı WKWebView deposundan instagram.com ve facebook.com kayıtlarını (alt alan adları
 * dahil) siler. Yalnız iOS; modül yoksa hata verir ki eski oturumla sessizce devam edilmesin.
 */
export async function clearInstagramData(): Promise<void> {
  const mod = requireOptionalNativeModule<IgCookiesNative>('IgCookies');
  if (!mod) throw new Error('IgCookies native module missing');
  await mod.clearInstagramData();
}
