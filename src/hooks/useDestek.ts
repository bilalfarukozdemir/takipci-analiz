import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import {
  baglan,
  bitmemisIslemleriGetir,
  magazaylaEsitle,
  type Product,
  type Purchase,
  type PurchaseError,
  satinAlmaGuncellendiDinle,
  satinAlmaHatasiDinle,
  satinAlmayiBaslat,
  satinAlmayiTamamla,
  satinAlmalariGetir,
  urunleriGetir,
} from '../lib/iap';
import { esitlemeyiDene, guncellemeSonucu, hataSonucu, reklamKaldirUrunId } from '../lib/satinAlmaIstek';
import {
  bitirmeyiBirak,
  bitirmeyiUstlen,
  iadeEdildiMi,
  okunanSahiplik,
  sahiplikVarMi,
  taramadaOnayla,
  taramaZamaniGeldiMi,
  yarimKalanlariBitir,
} from '../lib/satinAlmaOnay';

/** Play Console ve App Store Connect'teki tek seferlik, tüketilmeyen reklam kaldırma ürünü. */
export const REKLAMLARI_KALDIR_URUN_ID = reklamKaldirUrunId(Platform.OS);

export type DestekDurumu =
  | 'yukleniyor'
  | 'hazir'
  | 'satin-aliniyor'
  | 'onay-bekleniyor'
  | 'tesekkur'
  | 'hata'
  | 'magaza-yok';

const IOS = Platform.OS === 'ios';

/** Mağaza hata kodunu kart durumuna çevirir: iptal sessiz, ertelenen ödeme onay bekler. */
function hataDurumu(kod: string | null | undefined): DestekDurumu {
  const sonuc = hataSonucu(kod, Platform.OS);
  return sonuc === 'iptal' ? 'hazir' : sonuc === 'bekliyor' ? 'onay-bekleniyor' : 'hata';
}

/**
 * Reklam kaldırma ürününü yükler ve satın alımı yönetir. Satın alma tek
 * seferliktir; tüketilmez ve sonraki açılışlarda sahipliği yeniden sorgulanır.
 */
export function useDestek() {
  const [durum, setDurum] = useState<DestekDurumu>('yukleniyor');
  const [urunler, setUrunler] = useState<Product[]>([]);
  const [aktifUrunId, setAktifUrunId] = useState<string | null>(null);
  const [reklamsiz, setReklamsiz] = useState(false);
  const [satinAlmalarKontrolEdildi, setSatinAlmalarKontrolEdildi] = useState(false);
  const iptalRef = useRef(false);
  const sonTaramaRef = useRef(0);
  // iOS: bitirilen ya da bitirilmekte olan işlem kimlikleri (işlem başına tek finishTransaction).
  const bitirilenlerRef = useRef(new Set<string>());
  // Mağaza bildirimi geldikçe artar; daha önce başlamış sahiplik okuması eskimiş sayılır.
  const bildirimNoRef = useRef(0);

  /** Taramadaki onay: Android'de onaysız PURCHASED alımları onaylar, iOS'ta bitirme yapmaz. */
  const onaylaTumunu = useCallback(
    (satinAlmalar: Purchase[]) =>
      taramadaOnayla(Platform.OS, satinAlmalar, REKLAMLARI_KALDIR_URUN_ID, (s) => satinAlmayiTamamla(s, false)),
    [],
  );

  /** iOS açılışı: yalnız bitirilmemiş işlem kuyruğunu bir kez bitirir; hata akışı etkilemez. */
  const yarimKalanlariTemizle = useCallback(async () => {
    if (!IOS) return;
    try {
      const bitmemisler = await bitmemisIslemleriGetir();
      if (iptalRef.current) return;
      await yarimKalanlariBitir(
        bitmemisler,
        REKLAMLARI_KALDIR_URUN_ID,
        (s) => satinAlmayiTamamla(s, false),
        bitirilenlerRef.current,
      );
    } catch (hata) {
      console.warn('[iap] yarım kalan işlemler okunamadı', hata);
    }
  }, []);

  /**
   * Gelen alımı işler (güncelleme dinleyicisi; iOS'ta ayrıca istek dönüşü).
   * Para alındıysa ürün önce verilir, bitirme/onay hatası kullanıcıyı etkilemez.
   */
  const alimiIsle = useCallback(async (purchase: Purchase) => {
    try {
      const sonuc = guncellemeSonucu(purchase.purchaseState, Platform.OS);
      if (sonuc !== 'verildi') {
        if (!iptalRef.current) {
          setAktifUrunId(null);
          setDurum(sonuc === 'bekliyor' ? 'onay-bekleniyor' : 'hazir');
        }
        return;
      }
      bildirimNoRef.current += 1;
      const productId = purchase.productId ?? '';
      if (!iptalRef.current) {
        const iade = iadeEdildiMi(purchase);
        if (productId === REKLAMLARI_KALDIR_URUN_ID) setReklamsiz(!iade);
        setAktifUrunId(null);
        setDurum(iade ? 'hazir' : 'tesekkur');
      }
      // iOS: aynı işlem ikinci kez bitirilmez. Android bugünkü gibi her teslimde onaylar.
      if (IOS && !bitirmeyiUstlen(bitirilenlerRef.current, purchase)) return;
      try {
        await satinAlmayiTamamla(purchase, false);
      } catch (hata) {
        if (IOS) bitirmeyiBirak(bitirilenlerRef.current, purchase);
        console.warn('[iap] satın alma onayı başarısız, sonraki taramada denenecek', hata);
      }
    } catch {
      if (!iptalRef.current) {
        setAktifUrunId(null);
        setDurum('hata');
      }
    }
  }, []);

  /**
   * Bağlanır, ürünü ve sahipliği okur. `magazaylaEsitlensin` yalnız Geri yükle
   * düğmesinden true gelir: iOS'ta önce App Store eşitlemesi yapılır.
   */
  const urunleriYukle = useCallback(async (magazaylaEsitlensin = false) => {
    setDurum('yukleniyor');
    setSatinAlmalarKontrolEdildi(false);
    try {
      const baglantiAcik = await baglan();
      if (!baglantiAcik) {
        if (!iptalRef.current) setDurum('magaza-yok');
        return;
      }

      if (magazaylaEsitlensin && IOS) {
        await esitlemeyiDene(Platform.OS, magazaylaEsitle);
        if (iptalRef.current) return;
      }

      const bildirimNo = bildirimNoRef.current;
      const [sonuc, satinAlmalar] = await Promise.all([
        urunleriGetir([REKLAMLARI_KALDIR_URUN_ID]),
        satinAlmalariGetir(),
      ]);
      if (iptalRef.current) return;

      sonTaramaRef.current = Date.now();
      // İade edilen / iptal edilen alım burada düşer.
      const guncel = bildirimNo === bildirimNoRef.current;
      const sahiplik = okunanSahiplik(
        Platform.OS, 'yukleme', sahiplikVarMi(satinAlmalar, REKLAMLARI_KALDIR_URUN_ID), guncel,
      );
      if (sahiplik !== null) setReklamsiz(sahiplik);
      void onaylaTumunu(satinAlmalar);
      void yarimKalanlariTemizle();
      setSatinAlmalarKontrolEdildi(true);
      setUrunler(sonuc);
      // iOS: okuma sürerken gelen bildirimin yazdığı durum (teşekkür) ezilmez.
      setDurum((d) => (IOS && !guncel && d !== 'yukleniyor' ? d : 'hazir'));
    } catch {
      if (!iptalRef.current) setDurum('magaza-yok');
    }
  }, [onaylaTumunu, yarimKalanlariTemizle]);

  useEffect(() => {
    // Google Play Billing (Android) ve StoreKit (iOS) dışında mağaza yok.
    if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
      setDurum('magaza-yok');
      return;
    }

    iptalRef.current = false;

    void urunleriYukle();

    // iOS'ta onayı sonradan gelen (Ask to Buy) alım da buradan gelir ve reklamsız durumu açar.
    const guncellemeAbonesi = satinAlmaGuncellendiDinle((purchase: Purchase) => {
      void alimiIsle(purchase);
    });

    const hataAbonesi = satinAlmaHatasiDinle((hata: PurchaseError) => {
      if (iptalRef.current) return;
      setAktifUrunId(null);
      // Kullanıcı iptali sessiz; iOS'ta ertelenen ödeme "onay bekleniyor".
      setDurum(hataDurumu(hata.code));
    });

    // Uygulama ön plana dönünce (en çok dakikada bir) sahipliği yeniden tara;
    // Android'de onaysız alımlar onaylanır, iOS'ta yalnız bitmemiş kuyruk yeniden denenir.
    const appDurumuAbonesi = AppState.addEventListener('change', (durumu) => {
      if (durumu !== 'active' || iptalRef.current) return;
      if (!taramaZamaniGeldiMi(Date.now(), sonTaramaRef.current)) return;
      sonTaramaRef.current = Date.now();
      (async () => {
        try {
          const bildirimNo = bildirimNoRef.current;
          const satinAlmalar = await satinAlmalariGetir();
          if (iptalRef.current) return;
          const sahiplik = okunanSahiplik(
            Platform.OS, 'on-plan', sahiplikVarMi(satinAlmalar, REKLAMLARI_KALDIR_URUN_ID),
            bildirimNo === bildirimNoRef.current,
          );
          if (sahiplik !== null) setReklamsiz(sahiplik);
          await onaylaTumunu(satinAlmalar);
          await yarimKalanlariTemizle();
        } catch (hata) {
          console.warn('[iap] ön plan taraması başarısız', hata);
        }
      })();
    });

    return () => {
      iptalRef.current = true;
      appDurumuAbonesi.remove();
      guncellemeAbonesi.remove();
      hataAbonesi.remove();
    };
  }, [urunleriYukle, onaylaTumunu, alimiIsle, yarimKalanlariTemizle]);

  const satinAl = useCallback(async (urunId: string) => {
    setAktifUrunId(urunId);
    setDurum('satin-aliniyor');
    try {
      const alim = await satinAlmayiBaslat(urunId);
      // iOS: istek dönüşündeki alım da işlenir; dinleyiciyle çakışırsa bitirme yine tek kez.
      if (IOS && alim) void alimiIsle(alim);
      else if (IOS) {
        // Mağaza ne alım ne hata döndürdüyse kart takılı kalmasın; sonuç gelirse dinleyici işler.
        setAktifUrunId(null);
        setDurum((d) => (d === 'satin-aliniyor' ? 'hazir' : d));
      }
    } catch (hata) {
      setAktifUrunId(null);
      if (!IOS) {
        setDurum('hata');
        return;
      }
      // iOS'ta iptal ve ertelenen ödeme istek reddi olarak da gelebilir.
      setDurum(hataDurumu((hata as { code?: string } | null)?.code));
    }
  }, [alimiIsle]);

  /** Mağaza ürünlerini ve önceki reklam kaldırma satın alımını yeniden sorgular. */
  const tekrarDene = useCallback(() => {
    iptalRef.current = false;
    void urunleriYukle();
  }, [urunleriYukle]);

  /** Geri yükle: iOS'ta App Store eşitlemesi + sahiplik okuması; Android'de tekrarDene ile aynı. */
  const geriYukle = useCallback(() => {
    iptalRef.current = false;
    void urunleriYukle(true);
  }, [urunleriYukle]);

  return {
    durum,
    urunler,
    aktifUrunId,
    reklamKaldirmaUrunu: urunler.find((urun) => urun.id === REKLAMLARI_KALDIR_URUN_ID),
    reklamsiz,
    reklamDurumuKontrolEdildi: satinAlmalarKontrolEdildi,
    satinAl,
    tekrarDene,
    geriYukle,
  };
}

export type DestekModel = ReturnType<typeof useDestek>;
