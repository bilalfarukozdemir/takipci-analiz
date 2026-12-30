import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { initI18n, syncSystemLanguage } from './src/i18n';
import { analyze, timestampIndex, unavailableCategories } from './src/lib/analyze';
import { clearAvatarCache, loadAvatarIndex } from './src/lib/avatars';
import { useDestek } from './src/hooks/useDestek';
import { BUYUK_DOSYA, pickFiles } from './src/lib/importer';
import {
  odulluReklamAcik,
  odulluReklamGoster,
  odulluReklamiHazirla,
  reklamlarAcik,
} from './src/lib/ads';
import { ornekModAcik, ornekOturum, type OrnekOturum } from './src/lib/ornekVeri';
import { dedupe, looksDateLimited, looksPartial, parseFiles, ZipContentError } from './src/lib/parse';
import { puanIsteginiPlanla } from './src/lib/review';
import {
  clearEverything,
  getIgSessionClearPending,
  setIgSessionClearPending,
  DEFAULT_SETTINGS,
  deleteSnapshot,
  getSettings,
  getWhitelist,
  listSnapshots,
  loadSnapshot,
  saveSettings,
  saveSnapshot,
  type Settings,
  setWhitelist,
} from './src/lib/storage';
import { Connect, type Totals } from './src/screens/Connect';
import { Help } from './src/screens/Help';
import { History } from './src/screens/History';
import { SettingsScreen } from './src/screens/Settings';
import { PremiumScreen } from './src/screens/Premium';
import { Home } from './src/screens/Home';
import { ListScreen } from './src/screens/ListScreen';
import { C } from './src/theme';
import { ReklamBandi } from './src/ui/ReklamBandi';
import {
  type CatKey,
  EMPTY_DATA,
  type IgUser,
  type SnapshotData,
  type SnapshotMeta,
} from './src/types';

type Tab = 'home' | 'history' | 'help' | 'settings';

type T = (key: string, opts?: Record<string, unknown>) => string;

// Yerel modül yalnız iOS'ta istenir; Android'de hiç yüklenmez.
const igCookies = (): typeof import('./modules/ig-cookies') => require('./modules/ig-cookies');

/** Örnek veri modu yalnız iOS'ta; Android'de düğme ve bant hiç yok. */
const ORNEK_ACIK = ornekModAcik(Platform.OS);
/** Mağaza görseli derlemesinde (`scripts/ios-ekran.sh`) örnek bandı gizlenir; yayın derlemesinde hiç set edilmez. */
const EKRAN_CEKIMI = process.env.EXPO_PUBLIC_EKRAN_CEKIMI === '1';

/** Silinen kayıttan sonra yeni/eski seçimi (gerçek ve örnek kayıtlar için aynı kural). */
function silinceSec(list: SnapshotMeta[], currentId: string | null, prevId: string | null, id: string) {
  const yeniCurrent = currentId === id ? list[0]?.id ?? null : currentId;
  const cur = list.find((s) => s.id === yeniCurrent);
  let yeniPrev = prevId === id ? null : prevId;
  const pv = list.find((s) => s.id === yeniPrev);
  // eski kayıt silinmişse ya da artık yeni kayıttan sonra geliyorsa yenisini seç
  if (!pv || !cur || pv.createdAt >= cur.createdAt) {
    yeniPrev = cur ? list.find((s) => s.createdAt < cur.createdAt)?.id ?? null : null;
  }
  return { yeniCurrent, yeniPrev };
}

const TAB_KEYS: { key: Tab; labelKey: string; icon: string }[] = [
  { key: 'home', labelKey: 'tabs.home', icon: '📊' },
  { key: 'history', labelKey: 'tabs.history', icon: '🗂️' },
  { key: 'help', labelKey: 'tabs.help', icon: '❓' },
  { key: 'settings', labelKey: 'tabs.settings', icon: '⚙️' },
];

function onay(t: T, title: string, message: string, okText?: string): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
        { text: okText ?? t('common.continueBtn'), onPress: () => resolve(true) },
      ],
      { cancelable: false }
    );
  });
}

/** Beklenenden kısa gelen liste varsa sorar; kısa liste karşılaştırmayı yanlış yapar. */
async function kisaListeOnayi(
  t: T,
  listeler: { adKey: string; got: number; expected: number | null }[]
): Promise<boolean> {
  const kisa = listeler.filter((l) => looksPartial(l.got, l.expected));
  if (!kisa.length) return true;
  const satirlar = kisa.map((l) => `${t(l.adKey)}: ${l.got} / ${l.expected}`).join('\n');
  return onay(
    t,
    t('app.alerts.partialList.title'),
    t('app.alerts.partialList.message', { lists: satirlar }),
    t('common.save')
  );
}

function sorTur(t: T, name: string): Promise<'followers' | 'following' | null> {
  return new Promise((resolve) => {
    Alert.alert(
      t('app.fileType.title'),
      t('app.fileType.message', { name }),
      [
        { text: t('app.fileType.followers'), onPress: () => resolve('followers') },
        { text: t('app.fileType.following'), onPress: () => resolve('following') },
        { text: t('common.skip'), style: 'cancel', onPress: () => resolve(null) },
      ],
      { cancelable: false }
    );
  });
}

function Main() {
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const destek = useDestek();
  const bannerReklamiAcik =
    destek.reklamDurumuKontrolEdildi && !destek.reklamsiz && reklamlarAcik();
  const odulluReklamGosterilebilir =
    destek.reklamDurumuKontrolEdildi && !destek.reklamsiz;
  const listeAcmaBekliyor = useRef(false);
  // Reklamı izlenerek açılan liste sayfaları; yeni analizde sıfırlanır.
  const [acikListeler, setAcikListeler] = useState<Set<CatKey>>(new Set());

  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>('home');
  const [openCat, setOpenCat] = useState<CatKey | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [igSessionClear, setIgSessionClear] = useState(false);
  const [premiumOpen, setPremiumOpen] = useState(false);

  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [prevId, setPrevId] = useState<string | null>(null);
  const [currentData, setCurrentData] = useState<SnapshotData | null>(null);
  const [prevData, setPrevData] = useState<SnapshotData | null>(null);

  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Örnek veri modu: yalnız bellekte; gerçek kayıt, işaret ve seçimlere dokunmaz.
  const [ornek, setOrnek] = useState<OrnekOturum | null>(null);
  const ornekRef = useRef(ornek);
  ornekRef.current = ornek;
  const [ornekIsaret, setOrnekIsaret] = useState<Set<string>>(new Set());
  // Örneğe girerken gerçek analizin reklamla açılmış listeleri; çıkınca geri konur.
  const gercekAcikListeler = useRef<Set<CatKey> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(() => {
    if (odulluReklamGosterilebilir) odulluReklamiHazirla();
  }, [odulluReklamGosterilebilir]);

  // ---- ilk yükleme ----
  useEffect(() => {
    (async () => {
      SystemUI.setBackgroundColorAsync(C.bg).catch(() => undefined);
      loadAvatarIndex();
      await initI18n();
      const [list, wl, ayarlar, igClear] = await Promise.all([
        listSnapshots(),
        getWhitelist(),
        getSettings(),
        getIgSessionClearPending(),
      ]);
      setSnapshots(list);
      setCurrentId(list[0]?.id ?? null);
      setPrevId(list[1]?.id ?? null);
      setMarked(new Set(wl));
      setSettings(ayarlar);
      setIgSessionClear(igClear);
      setReady(true);
    })();
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    if (!currentId) {
      setCurrentData(null);
      return;
    }
    loadSnapshot(currentId).then((d) => {
      if (alive) setCurrentData(d);
    });
    return () => {
      alive = false;
    };
  }, [currentId]);

  useEffect(() => {
    let alive = true;
    if (!prevId) {
      setPrevData(null);
      return;
    }
    loadSnapshot(prevId).then((d) => {
      if (alive) setPrevData(d);
    });
    return () => {
      alive = false;
    };
  }, [prevId]);

  // ---- telefonun dili / uygulamaya özel dil (Android 13+) değişmiş olabilir ----
  useEffect(() => {
    const sub = AppState.addEventListener('change', (durum) => {
      if (durum === 'active') syncSystemLanguage().catch(() => undefined);
    });
    return () => sub.remove();
  }, []);

  // ---- geri tuşu ----
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (premiumOpen) {
        setPremiumOpen(false);
        return true;
      }
      if (connectOpen) {
        setConnectOpen(false);
        return true;
      }
      if (openCat) {
        setOpenCat(null);
        return true;
      }
      if (tab !== 'home') {
        setTab('home');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [openCat, tab, connectOpen, premiumOpen]);

  // Ekranda gösterilen durum: örnekteyken bellekteki örnek, değilse gerçek kayıtlar.
  const ekranSnapshots = ornek ? ornek.metas : snapshots;
  const ekranCurrentId = ornek ? ornek.currentId : currentId;
  const ekranPrevId = ornek ? ornek.prevId : prevId;
  const ekranCurrentData = ornek
    ? (ornek.currentId ? ornek.veri[ornek.currentId] : null) ?? null
    : currentData;
  const ekranPrevData = ornek ? (ornek.prevId ? ornek.veri[ornek.prevId] : null) ?? null : prevData;
  const ekranMarked = ornek ? ornekIsaret : marked;

  const analysis = useMemo(
    () => (ekranCurrentData ? analyze(ekranCurrentData, ekranPrevData) : null),
    [ekranCurrentData, ekranPrevData]
  );

  const kilitli = useMemo(
    () =>
      ekranCurrentData ? unavailableCategories(ekranCurrentData, ekranPrevData) : new Set<CatKey>(),
    [ekranCurrentData, ekranPrevData]
  );

  const tsFor = useMemo(
    () => timestampIndex(ekranCurrentData ?? EMPTY_DATA()),
    [ekranCurrentData]
  );

  const currentMeta = useMemo(
    () => ekranSnapshots.find((s) => s.id === ekranCurrentId) ?? null,
    [ekranSnapshots, ekranCurrentId]
  );
  const prevMeta = useMemo(
    () => ekranSnapshots.find((s) => s.id === ekranPrevId) ?? null,
    [ekranSnapshots, ekranPrevId]
  );

  /** Örnekten çıkar; gerçek durum hiç değişmediği için olduğu gibi geri gelir. */
  const ornektenCik = useCallback(() => {
    setOrnek(null);
    setOrnekIsaret(new Set());
    // Örnekte açık liste gerçek veride reklamsız açık kalmasın.
    setOpenCat(null);
    if (gercekAcikListeler.current) {
      setAcikListeler(gercekAcikListeler.current);
      gercekAcikListeler.current = null;
    }
  }, []);

  /** Yalnız bellekte iki örnek görüntü açar; depolamaya, geçmişe, puan sayacına yazmaz. */
  const ornegeGir = useCallback(() => {
    if (!ORNEK_ACIK || ornek || busy) return;
    gercekAcikListeler.current = acikListeler;
    setAcikListeler(new Set());
    setOrnekIsaret(new Set());
    setOrnek(ornekOturum(Date.now(), t('sample.badge')));
    setTab('home');
    setOpenCat(null);
  }, [ornek, busy, acikListeler, t]);

  /** Bağlan örnekten temiz çıkarak açılır. */
  const baglanAc = useCallback(() => {
    if (ornek) ornektenCik();
    setConnectOpen(true);
  }, [ornek, ornektenCik]);

  /** Yeni anlık görüntüyü kaydeder ve karşılaştırma için seçer. */
  const kaydet = useCallback(
    async (data: SnapshotData, kaynak: string, mesaj: string) => {
      const meta = await saveSnapshot(data, kaynak);
      const list = await listSnapshots();
      // Dosya okunurken örneğe girilmiş olabilir; ref en güncel durumu verir.
      if (ornekRef.current) ornektenCik();
      setSnapshots(list);
      setCurrentId(meta.id);
      setPrevId(list.find((s) => s.id !== meta.id)?.id ?? null);
      setTab('home');
      setOpenCat(null);
      setConnectOpen(false);
      setAcikListeler(new Set());
      showToast(mesaj);
      puanIsteginiPlanla();
    },
    [showToast, ornektenCik]
  );

  // ---- Instagram'dan canlı çekim ----
  const canliBitti = useCallback(
    async (followers: IgUser[], following: IgUser[], totals: Totals) => {
      if (!followers.length && !following.length) {
        setConnectOpen(false);
        Alert.alert(t('app.alerts.emptyLive.title'), t('app.alerts.emptyLive.message'));
        return;
      }
      const devam = await kisaListeOnayi(t, [
        { adKey: 'app.list.followerList', got: followers.length, expected: totals.followers },
        { adKey: 'app.list.followingList', got: following.length, expected: totals.following },
      ]);
      if (!devam) {
        setConnectOpen(false);
        return;
      }
      await kaydet(
        { ...EMPTY_DATA(), followers, following },
        t('app.source.live'),
        t('app.messages.liveSaved', { f: followers.length, g: following.length })
      );
    },
    [kaydet, t]
  );

  // ---- içe aktarma ----
  const doImport = useCallback(async () => {
    if (busy) return;
    // Arşiv içe aktarma örnekten temiz çıkarak başlar.
    if (ornek) ornektenCik();
    let files;
    try {
      files = await pickFiles();
    } catch (e) {
      Alert.alert(t('app.alerts.pickFailed.title'), t('app.alerts.pickFailed.message'));
      return;
    }
    if (!files || !files.length) return;
    const toplam = files.reduce((a, f) => a + f.size, 0);
    if (toplam > BUYUK_DOSYA) {
      const devam = await onay(
        t,
        t('app.alerts.tooLarge.title'),
        t('app.alerts.tooLarge.message'),
        t('app.alerts.tooLarge.confirm')
      );
      if (!devam) return;
    }

    setBusy(true);
    // yükleniyor göstergesinin çizilmesi için bir tur bekle
    await new Promise((r) => setTimeout(r, 60));

    try {
      const res = parseFiles(files);

      // adı tanınmayan dosyalar için kullanıcıya sor
      for (const bilinmeyen of res.unknown) {
        const tur = await sorTur(t, bilinmeyen.name);
        if (!tur) continue;
        res.data[tur] = dedupe(res.data[tur].concat(bilinmeyen.users));
      }

      const fCount = res.data.followers.length;
      const gCount = res.data.following.length;

      if (fCount === 0 && gCount === 0) {
        Alert.alert(t('app.alerts.noFollowerData.title'), t('app.alerts.noFollowerData.message'));
        return;
      }

      if (fCount === 0 || gCount === 0) {
        const eksik = fCount === 0 ? t('app.list.followerList') : t('app.list.followingList');
        const devam = await onay(
          t,
          t('app.alerts.missingList.title'),
          t('app.alerts.missingList.message', { missing: eksik }),
          t('common.save')
        );
        if (!devam) return;
        res.data.eksik = [fCount === 0 ? 'followers' : 'following'];
      }

      const tamGibi = await kisaListeOnayi(t, [
        {
          adKey: 'app.list.followerList',
          got: fCount,
          expected: fCount + (res.unread.followers ?? 0),
        },
        {
          adKey: 'app.list.followingList',
          got: gCount,
          expected: gCount + (res.unread.following ?? 0),
        },
      ]);
      if (!tamGibi) return;

      if (looksDateLimited(res.data)) {
        const devam = await onay(
          t,
          t('app.alerts.dateRange.title'),
          t('app.alerts.dateRange.message'),
          t('common.save')
        );
        if (!devam) return;
      }

      const kaynak = files.length === 1 ? files[0].name : t('app.source.multipleFiles', { count: files.length });
      await kaydet(res.data, kaynak, t('app.messages.importSaved', { f: fCount, g: gCount }));
    } catch (e) {
      if (e instanceof ZipContentError) {
        Alert.alert(t('app.alerts.zipNoData.title'), t('app.alerts.zipNoData.message'));
      } else {
        Alert.alert(t('app.alerts.fileUnreadable.title'), t('app.alerts.fileUnreadable.message'));
      }
    } finally {
      setBusy(false);
    }
  }, [busy, kaydet, t, ornek, ornektenCik]);

  // ---- işaretleme ----
  const toggleMark = useCallback((username: string) => {
    if (ornek) {
      // Örnek işaretleri yalnız bellekte; beyaz listeye yazılmaz.
      setOrnekIsaret((prev) => {
        const next = new Set(prev);
        const k = username.toLowerCase();
        if (next.has(k)) next.delete(k);
        else next.add(k);
        return next;
      });
      return;
    }
    setMarked((prev) => {
      const next = new Set(prev);
      const k = username.toLowerCase();
      if (next.has(k)) next.delete(k);
      else next.add(k);
      setWhitelist([...next]).catch(() => undefined);
      return next;
    });
  }, [ornek]);

  const clearMarks = useCallback(() => {
    if (ornek) {
      setOrnekIsaret(new Set());
      return;
    }
    setMarked(new Set());
    setWhitelist([]).catch(() => undefined);
  }, [ornek]);

  // ---- geçmiş işlemleri ----
  const selectRole = useCallback(
    (role: 'current' | 'prev', id: string) => {
      // Örnekteyken seçim yalnız bellekteki örnek oturumunu değiştirir.
      const setCur = ornek
        ? (v: string | null) => setOrnek((o) => (o ? { ...o, currentId: v } : o))
        : setCurrentId;
      const setPv = ornek
        ? (v: string | null) => setOrnek((o) => (o ? { ...o, prevId: v } : o))
        : setPrevId;
      const secilen = ekranSnapshots.find((s) => s.id === id);
      if (!secilen) return;
      if (role === 'current') {
        setCur(id);
        // eski kayıt artık geçersizse otomatik olarak bir öncekini seç
        const p = ekranSnapshots.find((s) => s.id === ekranPrevId);
        if (!p || p.createdAt >= secilen.createdAt) {
          setPv(ekranSnapshots.find((s) => s.createdAt < secilen.createdAt)?.id ?? null);
        }
        showToast(t('app.messages.selectedAsNew'));
      } else {
        if (id === ekranPrevId) {
          setPv(null);
          return;
        }
        if (id === ekranCurrentId) {
          showToast(t('app.messages.sameRecordError'));
          return;
        }
        const c = ekranSnapshots.find((s) => s.id === ekranCurrentId);
        if (c && secilen.createdAt >= c.createdAt) {
          showToast(t('app.messages.oldMustBeEarlier'));
          return;
        }
        setPv(id);
        showToast(t('app.messages.selectedAsOld'));
      }
    },
    [ornek, ekranSnapshots, ekranCurrentId, ekranPrevId, showToast, t]
  );

  const removeSnapshot = useCallback(
    async (id: string) => {
      if (ornek) {
        // Örnek kaydı yalnız bellekten düşer; deleteSnapshot çağrılmaz.
        const list = ornek.metas.filter((s) => s.id !== id);
        if (!list.length) {
          ornektenCik();
        } else {
          const { yeniCurrent, yeniPrev } = silinceSec(list, ornek.currentId, ornek.prevId, id);
          setOrnek({ ...ornek, metas: list, currentId: yeniCurrent, prevId: yeniPrev });
        }
        showToast(t('app.messages.recordDeleted'));
        return;
      }
      await deleteSnapshot(id);
      const list = await listSnapshots();
      setSnapshots(list);

      const { yeniCurrent, yeniPrev } = silinceSec(list, currentId, prevId, id);

      setCurrentId(yeniCurrent);
      setPrevId(yeniPrev);
      showToast(t('app.messages.recordDeleted'));
    },
    [ornek, ornektenCik, currentId, prevId, showToast, t]
  );

  const avatarlariAyarla = useCallback((v: boolean) => {
    setSettings((prev) => {
      const next = { ...prev, avatars: v };
      saveSettings(next).catch(() => undefined);
      return next;
    });
  }, []);

  const wipe = useCallback(async () => {
    // Onaylı gerçek silme işlemi; örnek açıksa kapanır ki temizlenmiş gerçek durum görünsün.
    if (ornek) ornektenCik();
    await clearEverything();
    setIgSessionClear(true);
    if (Platform.OS === 'ios') {
      // Oturum hemen silinir; olmazsa bayrak kalır, sonraki Bağlan açılışı siler.
      try {
        await igCookies().clearInstagramData();
        await setIgSessionClearPending(false);
        setIgSessionClear(false);
      } catch (hata) {
        console.warn('[ig] oturum silinemedi, sonraki açılışta denenecek', hata);
      }
    }
    clearAvatarCache();
    setSnapshots([]);
    setCurrentId(null);
    setPrevId(null);
    setCurrentData(null);
    setPrevData(null);
    setMarked(new Set());
    setTab('home');
    setOpenCat(null);
    showToast(t('app.messages.allDataCleared'));
  }, [showToast, t, ornek, ornektenCik]);

  /** Boş olmayan, henüz açılmamış liste reklamla açılır (Premium'da hiç reklam yok). */
  const listeReklamli = useCallback(
    (key: CatKey) =>
      odulluReklamGosterilebilir &&
      odulluReklamAcik() &&
      !acikListeler.has(key) &&
      (analysis?.[key].length ?? 0) > 0,
    [odulluReklamGosterilebilir, acikListeler, analysis]
  );

  const kategoriyiAc = useCallback(
    (key: CatKey) => {
      if (!listeReklamli(key)) {
        setOpenCat(key);
        return;
      }
      if (listeAcmaBekliyor.current) return;
      listeAcmaBekliyor.current = true;
      void odulluReklamGoster()
        .catch(() => 'yok' as const)
        .then((sonuc) => {
          listeAcmaBekliyor.current = false;
          // Yarıda kapatılırsa sayfa açılmaz; reklam hiç gelmediyse kullanıcı cezalandırılmaz.
          if (sonuc === 'iptal') return;
          if (sonuc === 'odul') setAcikListeler((s) => new Set(s).add(key));
          setOpenCat(key);
        });
    },
    [listeReklamli]
  );

  if (!ready) {
    return (
      <View style={[st.root, st.center]}>
        <ActivityIndicator color={C.pink} size="large" />
      </View>
    );
  }

  const tabBarVisible = !openCat && !connectOpen && !premiumOpen;
  // Örnek bandı üst güvenli alanı kendisi alır; altındaki ekran ayrıca boşluk bırakmaz.
  const ornekBandi = !!ornek && !connectOpen && !EKRAN_CEKIMI;
  const ustBosluk = ornekBandi ? 0 : insets.top;

  return (
    <View style={st.root}>
      {ornekBandi ? (
        <View style={[st.ornekBant, { paddingTop: insets.top + 6 }]}>
          <View style={st.ornekRozet}>
            <Text style={st.ornekRozetTxt} numberOfLines={1}>
              🧪 {t('sample.badge')}
            </Text>
          </View>
          <Pressable
            onPress={ornektenCik}
            hitSlop={8}
            accessibilityRole="button"
            style={({ pressed }) => [st.ornekCik, { opacity: pressed ? 0.7 : 1 }]}>
            <Text style={st.ornekCikTxt} numberOfLines={1}>
              {t('sample.exit')}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {premiumOpen ? (
        <View style={{ flex: 1, paddingTop: ustBosluk }}>
          <PremiumScreen destek={destek} onBack={() => setPremiumOpen(false)} />
        </View>
      ) : connectOpen ? (
        <View
          style={{
            flex: 1,
            paddingTop: insets.top,
            paddingBottom: bannerReklamiAcik ? 0 : insets.bottom,
          }}>
          <Connect
            onBack={() => setConnectOpen(false)}
            onFinish={canliBitti}
            clearSession={igSessionClear}
            onSessionClearStart={() => {
              setIgSessionClear(true);
              return setIgSessionClearPending(true);
            }}
            onSessionCleared={() => {
              setIgSessionClear(false);
              setIgSessionClearPending(false).catch(() => undefined);
            }}
          />
        </View>
      ) : openCat && analysis ? (
        <View style={{ flex: 1, paddingTop: ustBosluk }}>
          <ListScreen
            catKey={openCat}
            users={analysis[openCat]}
            tsFor={tsFor}
            marked={ekranMarked}
            onToggleMark={toggleMark}
            onBack={() => setOpenCat(null)}
            onToast={showToast}
            bottomInset={bannerReklamiAcik ? 0 : insets.bottom}
            // Örnek adlar kurgusal: fotoğraf istenmez, Instagram profili açılmaz.
            showAvatars={settings.avatars && !ornek}
            profilAcilmaz={!!ornek}
          />
        </View>
      ) : tab === 'home' ? (
        <Home
          topInset={ustBosluk}
          meta={currentMeta}
          prevMeta={prevMeta}
          kilitli={kilitli}
          analysis={analysis}
          busy={busy}
          onImport={doImport}
          onConnect={baglanAc}
          onOpenCat={kategoriyiAc}
          listeReklamli={listeReklamli}
          onHelp={() => setTab('help')}
          onPremium={() => setPremiumOpen(true)}
          premiumActive={destek.reklamsiz}
          onSample={ORNEK_ACIK && !ornek ? ornegeGir : undefined}
        />
      ) : tab === 'history' ? (
        <View style={{ flex: 1, paddingTop: ustBosluk }}>
          <History
            snapshots={ekranSnapshots}
            currentId={ekranCurrentId}
            prevId={ekranPrevId}
            onSelect={selectRole}
            onDelete={removeSnapshot}
            onImport={doImport}
            onConnect={baglanAc}
            busy={busy}
            onPremium={() => setPremiumOpen(true)}
            premiumActive={destek.reklamsiz}
          />
        </View>
      ) : tab === 'settings' ? (
        <View style={{ flex: 1, paddingTop: ustBosluk }}>
          <SettingsScreen markedCount={ekranMarked.size} onClearMarks={clearMarks} onClearAll={wipe}
            avatarsOn={settings.avatars} onToggleAvatars={avatarlariAyarla}
            onPremium={() => setPremiumOpen(true)} premiumActive={destek.reklamsiz} />
        </View>
      ) : (
        <View style={{ flex: 1, paddingTop: ustBosluk }}>
          <Help onImport={doImport} onConnect={baglanAc}
            onPremium={() => setPremiumOpen(true)} premiumActive={destek.reklamsiz} />
        </View>
      )}

      {tabBarVisible ? (
        <View
          style={[
            st.tabBar,
            { paddingBottom: bannerReklamiAcik ? 8 : Math.max(insets.bottom, 8) },
          ]}>
          {TAB_KEYS.map((tabItem) => {
            const active = tab === tabItem.key;
            return (
              <Pressable
                key={tabItem.key}
                onPress={() => {
                  setTab(tabItem.key);
                  setOpenCat(null);
                }}
                style={({ pressed }) => [st.tab, { opacity: pressed ? 0.6 : 1 }]}>
                <Text style={[st.tabIcon, !active && { opacity: 0.45 }]}>{tabItem.icon}</Text>
                <Text style={[st.tabLabel, active && { color: C.text, fontWeight: '800' }]}>
                  {t(tabItem.labelKey)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {bannerReklamiAcik ? (
        <View style={[st.bannerDock, { paddingBottom: insets.bottom }]}>
          <ReklamBandi gizle={false} />
        </View>
      ) : null}

      {busy ? (
        <View style={st.overlay} pointerEvents="auto">
          <View style={st.overlayCard}>
            <ActivityIndicator color={C.pink} size="large" />
            <Text style={st.overlayTxt}>{t('common.loadingFile')}</Text>
          </View>
        </View>
      ) : null}

      {toast ? (
        <View
          style={[st.toast, { bottom: (tabBarVisible ? 78 : 24) + Math.max(insets.bottom, 8) }]}
          pointerEvents="none">
          <Text style={st.toastTxt}>{toast}</Text>
        </View>
      ) : null}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Main />
    </SafeAreaProvider>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: C.bgAlt,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.border,
    paddingTop: 8,
  },
  bannerDock: { backgroundColor: C.bg },
  ornekBant: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 6,
    backgroundColor: C.bgAlt,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.border,
  },
  ornekRozet: {
    flexShrink: 1,
    backgroundColor: `${C.yellow}22`,
    borderColor: C.yellow,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  ornekRozetTxt: { color: C.yellow, fontSize: 12, fontWeight: '800' },
  ornekCik: {
    flexShrink: 0,
    backgroundColor: C.cardAlt,
    borderColor: C.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  ornekCikTxt: { color: C.text, fontSize: 12.5, fontWeight: '700' },
  tab: { flex: 1, alignItems: 'center', gap: 3 },
  tabIcon: { fontSize: 19 },
  tabLabel: { color: C.dim, fontSize: 11, fontWeight: '600' },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayCard: {
    backgroundColor: C.card,
    borderRadius: 18,
    paddingVertical: 26,
    paddingHorizontal: 34,
    alignItems: 'center',
    gap: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  overlayTxt: { color: C.text, fontSize: 14, fontWeight: '600' },
  toast: {
    position: 'absolute',
    left: 24,
    right: 24,
    backgroundColor: '#26262F',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: C.border,
  },
  toastTxt: { color: C.text, fontSize: 13, textAlign: 'center', fontWeight: '600' },
});
