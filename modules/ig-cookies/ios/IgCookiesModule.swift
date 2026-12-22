import ExpoModulesCore
import WebKit

public class IgCookiesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("IgCookies")

    // react-native-webview incognito'su kalıcı depoya dokunmaz; oturum buradan silinir.
    // Yalnız Instagram/Facebook kayıtları gider, uygulamanın diğer verisi kalır.
    AsyncFunction("clearInstagramData") { @MainActor () async throws in
      let store = WKWebsiteDataStore.default()
      let types = WKWebsiteDataStore.allWebsiteDataTypes()
      let records = await store.dataRecords(ofTypes: types)
      let hedef = records.filter { IgCookiesModule.hedefMi($0.displayName) }
      if !hedef.isEmpty {
        await store.removeData(ofTypes: types, for: hedef)
      }
      // Kayıt listesinde görünmeyen ya da arada yazılan çerez kalmasın.
      let cerezler = await store.httpCookieStore.allCookies()
      for cerez in cerezler where IgCookiesModule.hedefMi(cerez.domain) {
        await store.httpCookieStore.deleteCookie(cerez)
      }
    }
  }

  private static let alanlar = ["instagram.com", "facebook.com"]

  // Alt alan adları dahil (www.instagram.com, m.facebook.com…).
  static func hedefMi(_ ad: String) -> Bool {
    let kucuk = ad.lowercased()
    return alanlar.contains { kucuk == $0 || kucuk.hasSuffix("." + $0) }
  }
}
