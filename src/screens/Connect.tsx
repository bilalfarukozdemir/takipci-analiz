import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { sayi } from '../lib/fmt';
import {
  HARVEST_JS,
  type LiveKind,
  LOGIN_URL,
  girisSayfasiMi,
  parseMessage,
  PROBE_JS,
  STOP_JS,
} from '../lib/igLive';
import { C, S } from '../theme';
import type { IgUser } from '../types';
import { Btn, Card, Header } from '../ui/kit';

/** İlerleme durmuşsa bu süre sonunda hata gösterilir. */
const WATCHDOG_MS = 75000;
const GITHUB_URL = 'https://github.com/bilalfarukozdemir/takipci-analiz';
/** Giriş sayfasında WebView süreci üst üste ölürse en çok bu kadar yeniden yüklenir. */
const SUREC_YENIDEN_SINIR = 2;

// iOS'ta incognito yalnız geçici depo açar, kalıcı oturumu silmez; temizlik yerel modülle yapılır.
const IOS = Platform.OS === 'ios';
/** Silmeden önce eski WebView'in kapanması için beklenir; yoksa süren istek çerezi geri yazabilir. */
const WEBVIEW_KAPANMA_MS = 400;
// Yerel modül yalnız iOS'ta istenir; Android'de hiç yüklenmez.
const igCookies = (): typeof import('../../modules/ig-cookies') => require('../../modules/ig-cookies');

export type Totals = { followers: number | null; following: number | null };

type Phase = 'login' | 'ready' | 'working' | 'error';

type Props = {
  onBack: () => void;
  /** `totals`: Instagram'ın profilde bildirdiği sayılar; alınamadıysa null. */
  onFinish: (followers: IgUser[], following: IgUser[], totals: Totals) => void;
  /** "Tüm verileri sil" sonrası: pencere açılırken Instagram çerezleri de silinir. */
  clearSession?: boolean;
  onSessionCleared?: () => void;
  /** iOS: silme başlamadan kalıcı bayrağı yazar; yarım kalırsa sonraki açılış yeniden siler. */
  onSessionClearStart?: () => Promise<void>;
};

/** connect.errors.<kod>.title / .message anahtarlarına karşılık gelir (src/i18n/{tr,en}.json). */
const HATA_KODLARI = ['session', 'challenge', 'limit', 'http', 'timeout', 'cancel', 'unknown'] as const;

export function Connect({ onBack, onFinish, clearSession = false, onSessionCleared, onSessionClearStart }: Props) {
  const { t } = useTranslation();
  const web = useRef<WebView>(null);
  const followers = useRef(new Map<string, IgUser>());
  const following = useRef(new Map<string, IgUser>());
  const sonHareket = useRef(Date.now());
  const [loginGeneration, setLoginGeneration] = useState(0);
  const loginGenerationRef = useRef(0);
  const sessionInvalid = useRef(false);
  // `incognito` Android'de uygulamanın TÜM WebView çerezlerini siler; "bu cihaza güven"
  // çerezi de gider ve Instagram her girişte doğrulama ister. Bu yüzden yalnız bilerek
  // temiz başlanan pencerede açık olur.
  const [incognito, setIncognito] = useState(!IOS && clearSession);
  // iOS: silme bitene kadar WebView kurulmaz; başarısızsa temiz pencere isteği bekler.
  const [temizleniyor, setTemizleniyor] = useState(IOS && clearSession);
  const temizBekliyor = useRef(IOS && clearSession);
  const bayrakBekliyor = useRef(clearSession);
  const temizlemeNo = useRef(0);
  const acik = useRef(true);
  // WebContent süreci öldüyse "tekrar dene" yeni WebView kurar.
  const surecOldu = useRef(false);
  const surecYeniden = useRef(0);
  const sessionRetries = useRef(0);
  const [username, setUsername] = useState('');

  const [phase, setPhase] = useState<Phase>('login');
  const [hata, setHata] = useState<string>('unknown');
  const [hataDetay, setHataDetay] = useState('');
  const [totals, setTotals] = useState<Totals>({ followers: null, following: null });
  const totalsRef = useRef(totals);
  const [ilerleme, setIlerleme] = useState<{ kind: LiveKind; count: number } | null>(null);

  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const changePhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  // Kalıcı depodan Instagram verisini siler; eski ya da ekran kapandıktan sonra gelen sonuç yok sayılır.
  const temizle = useCallback(() => {
    const no = ++temizlemeNo.current;
    temizBekliyor.current = true;
    bayrakBekliyor.current = true;
    web.current?.stopLoading();
    setTemizleniyor(true);
    const bitti = (hataVar: boolean) => {
      if (!acik.current || no !== temizlemeNo.current) return;
      if (hataVar) {
        // WebView eski oturumla kurulmaz; "tekrar dene" silmeyi yeniden dener.
        setHata('unknown');
        setHataDetay('session-clear');
        changePhase('error');
        return;
      }
      temizBekliyor.current = false;
      setTemizleniyor(false);
      if (bayrakBekliyor.current) {
        bayrakBekliyor.current = false;
        onSessionCleared?.();
      }
    };
    const sil = async () => {
      // Bayrak yazılamazsa bellekteki hâli bu oturumu yine korur.
      await onSessionClearStart?.().catch(() => undefined);
      await new Promise((r) => setTimeout(r, WEBVIEW_KAPANMA_MS));
      await igCookies().clearInstagramData();
    };
    sil().then(() => bitti(false), () => bitti(true));
  }, [changePhase, onSessionCleared, onSessionClearStart]);

  useEffect(() => {
    if (clearSession) {
      if (IOS) temizle();
      else onSessionCleared?.();
    }
    // Çerez silme bu pencerenin açılışında bir kez olur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    acik.current = true;
    return () => {
      acik.current = false;
    };
  }, []);

  const yeniPencere = useCallback((temiz: boolean) => {
    web.current?.injectJavaScript(STOP_JS);
    followers.current.clear();
    following.current.clear();
    setTotals({ followers: null, following: null });
    setIlerleme(null);
    setUsername('');
    sessionInvalid.current = false;
    surecOldu.current = false;
    loginGenerationRef.current += 1;
    setLoginGeneration(loginGenerationRef.current);
    changePhase('login');
    if (!IOS) setIncognito(temiz);
    else if (temiz || temizBekliyor.current) temizle();
  }, [changePhase, temizle]);

  // Güvenlik doğrulaması bu ekranda tamamlanamadığı için temiz başlar. Düşen oturumda güven
  // çerezi korunur; aynı hata ikinci kez gelirse eski çerez sorun demektir, temizlenir.
  const yenidenGiris = useCallback(() => {
    const temiz = hata === 'challenge' || sessionRetries.current > 0;
    sessionRetries.current += 1;
    yeniPencere(temiz);
  }, [hata, yeniPencere]);

  const farkliHesap = useCallback(() => yeniPencere(true), [yeniPencere]);

  // ilerleme durursa kullanıcıyı bekletme
  useEffect(() => {
    if (phase !== 'working') return;
    const id = setInterval(() => {
      if (Date.now() - sonHareket.current > WATCHDOG_MS) {
        setHata('timeout');
        web.current?.injectJavaScript(STOP_JS);
        changePhase('error');
      }
    }, 5000);
    return () => clearInterval(id);
  }, [phase, changePhase]);

  // Oturumla ilgisi olmayan hatalarda (hız sınırı, zaman aşımı, durdurma) aynı oturumla
  // tekrar denenir; her denemede yeniden giriş istemek Instagram'ın şüphesini artırır.
  const tekrarDene = useCallback(() => {
    // Silme yarım kaldıysa ya da WebView süreci öldüyse sayfa yeniden kurulur.
    if (temizBekliyor.current || surecOldu.current) {
      surecYeniden.current = 0;
      yeniPencere(false);
      return;
    }
    followers.current.clear();
    following.current.clear();
    setIlerleme(null);
    setHataDetay('');
    changePhase('ready');
  }, [changePhase, yeniPencere]);

  const basla = useCallback(() => {
    if (sessionInvalid.current) return;
    followers.current.clear();
    following.current.clear();
    setIlerleme(null);
    setHataDetay('');
    sonHareket.current = Date.now();
    changePhase('working');
    web.current?.injectJavaScript(HARVEST_JS);
  }, [changePhase]);

  const durdur = useCallback(() => {
    web.current?.injectJavaScript(STOP_JS);
    setHata('cancel');
    changePhase('error');
  }, [changePhase]);

  // Yalnız iOS: bellek baskısında WebContent süreci ölürse sayfa beyaz kalır.
  const onSurecBitti = useCallback(() => {
    if (loginGeneration !== loginGenerationRef.current) return;
    const hataGoster = () => {
      surecOldu.current = true;
      setHata('unknown');
      setHataDetay('webview-terminated');
      changePhase('error');
    };
    if (phaseRef.current === 'working') hataGoster();
    else if (phaseRef.current === 'error') surecOldu.current = true;
    // Giriş aşamasında oturum korunarak yeniden yüklenir; üst üste ölürse döngüye girmez.
    else if (surecYeniden.current < SUREC_YENIDEN_SINIR) {
      surecYeniden.current += 1;
      yeniPencere(false);
    } else hataGoster();
  }, [loginGeneration, changePhase, yeniPencere]);

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      if (loginGeneration !== loginGenerationRef.current) return;
      const m = parseMessage(e.nativeEvent.data);
      if (!m) return;
      if (sessionInvalid.current) return;
      if (['chunk', 'totals', 'progress', 'done'].includes(m.t) && phaseRef.current !== 'working') return;
      sonHareket.current = Date.now();

      switch (m.t) {
        case 'state':
          if (m.logged && phaseRef.current === 'login') {
            setUsername(m.username ?? '');
            changePhase('ready');
          }
          else if (!m.logged && (phaseRef.current === 'ready' || phaseRef.current === 'working')) {
            sessionInvalid.current = true;
            web.current?.injectJavaScript(STOP_JS);
            setHata('session');
            changePhase('error');
          }
          break;

        case 'totals':
          totalsRef.current = { followers: m.followers, following: m.following };
          setTotals(totalsRef.current);
          break;

        case 'chunk': {
          const hedef = m.kind === 'followers' ? followers.current : following.current;
          for (const u of m.users) {
            const k = u.u.toLowerCase();
            if (hedef.has(k)) continue;
            const kayit: IgUser = { u: u.u };
            if (u.n) kayit.n = u.n;
            if (u.p) kayit.p = u.p;
            hedef.set(k, kayit);
          }
          break;
        }

        case 'progress':
          setIlerleme({ kind: m.kind, count: m.count });
          break;

        case 'done':
          onFinish(
            [...followers.current.values()],
            [...following.current.values()],
            totalsRef.current
          );
          break;

        case 'error':
          if (m.code === 'cancel') return; // durdurmayı zaten biz gösterdik
          web.current?.injectJavaScript(STOP_JS);
          if (m.code === 'session' || m.code === 'challenge') sessionInvalid.current = true;
          setHata(m.code);
          setHataDetay(m.detail ?? '');
          changePhase('error');
          break;
      }
    },
    [onFinish, loginGeneration, changePhase]
  );

  const toplam = ilerleme?.kind === 'followers' ? totals.followers : totals.following;
  const hataKodu = (HATA_KODLARI as readonly string[]).includes(hata) ? hata : 'unknown';

  return (
    <View style={{ flex: 1 }}>
      <Header
        title={t('connect.headerTitle')}
        subtitle={
          phase === 'login'
            ? t('connect.subtitleLogin')
            : phase === 'working'
              ? t('connect.subtitleWorking')
              : undefined
        }
        onBack={onBack}
      />

      <View style={{ flex: 1 }}>
        {temizleniyor ? (
          <View style={st.bekle}>
            <ActivityIndicator color={C.pink} size="large" />
          </View>
        ) : (
          <WebView
            key={loginGeneration}
            ref={web}
            source={{ uri: LOGIN_URL }}
            onMessage={onMessage}
            onContentProcessDidTerminate={IOS ? onSurecBitti : undefined}
            injectedJavaScript={PROBE_JS}
            incognito={incognito}
            javaScriptEnabled
            domStorageEnabled
            sharedCookiesEnabled={false}
            thirdPartyCookiesEnabled
            originWhitelist={['https://*']}
            // Yalnız ana sayfa geçişi süzülür; doğrulama gibi iç çerçeveler serbest.
            onShouldStartLoadWithRequest={
              IOS ? (r) => r.isTopFrame === false || girisSayfasiMi(r.url) : undefined
            }
            setSupportMultipleWindows={false}
            style={{ flex: 1, backgroundColor: C.bg, opacity: phase === 'login' ? 1 : 0 }}
          />
        )}

        {phase !== 'login' ? (
          <View style={st.overlay}>
            {phase === 'ready' ? (
              <Card>
                <Text style={st.h}>{t('connect.ready.title')}</Text>
                {username ? (
                  <Text style={[st.p, st.account]}>{t('connect.ready.account', { username })}</Text>
                ) : null}
                <Text style={st.p}>{t('connect.ready.text')}</Text>
                <Text style={[st.p, { color: C.yellow, marginTop: 10 }]}>
                  {t('connect.ready.warning')}
                </Text>
                <View style={{ height: 16 }} />
                <Btn label={t('connect.ready.fetchButton')} icon="⬇️" onPress={basla} />
                <View style={{ height: 8 }} />
                <Btn label={t('connect.ready.switchAccount')} kind="ghost" onPress={farkliHesap} />
              </Card>
            ) : phase === 'working' ? (
              <Card>
                <View style={{ alignItems: 'center', gap: 14 }}>
                  <ActivityIndicator color={C.pink} size="large" />
                  <Text style={st.h}>
                    {ilerleme?.kind === 'following'
                      ? t('connect.working.fetchingFollowing')
                      : t('connect.working.fetchingFollowers')}
                  </Text>
                  <Text style={st.big}>
                    {sayi(ilerleme?.count ?? 0)}
                    {toplam ? <Text style={st.p}> / {sayi(toplam)}</Text> : null}
                  </Text>
                  <Text style={[st.p, { textAlign: 'center' }]}>
                    {t('connect.working.backgroundWarning')}
                  </Text>
                </View>
                <View style={{ height: 16 }} />
                <Btn label={t('connect.working.stopButton')} kind="ghost" onPress={durdur} />
              </Card>
            ) : (
              <Card>
                <Text style={st.h}>{t(`connect.errors.${hataKodu}.title`)}</Text>
                <Text style={st.p}>{t(`connect.errors.${hataKodu}.message`)}</Text>
                {hataDetay && (hata === 'http' || hata === 'unknown' || hata === 'limit') ? (
                  <Text style={[st.p, { marginTop: 6, color: C.sub, fontSize: 12 }]}>{hataDetay}</Text>
                ) : null}
                {followers.current.size ? (
                  <Text style={[st.p, { marginTop: 10, color: C.sub }]}>
                    {t('connect.error.partialData', {
                      f: sayi(followers.current.size),
                      g: sayi(following.current.size),
                    })}
                  </Text>
                ) : null}
                <View style={{ height: 16 }} />
                {hata === 'session' || hata === 'challenge' ? (
                  <Btn label={t('connect.error.loginAgainButton')} onPress={yenidenGiris} />
                ) : (
                  <Btn label={t('connect.error.retryButton')} onPress={tekrarDene} />
                )}
                <View style={{ height: 8 }} />
                <Btn label={t('connect.error.backButton')} kind="ghost" onPress={onBack} />
              </Card>
            )}
          </View>
        ) : null}
      </View>

      {phase === 'login' ? (
        <View style={st.note}>
          <ScrollView
            style={st.noteScroll}
            contentContainerStyle={st.noteContent}
            accessibilityLabel={t('connect.disclosure.accessibilityLabel')}
          >
            <Text style={st.noteTxt}>
              {t('connect.disclosure.openSource')}
              <Text
                style={st.noteLink}
                accessibilityRole="link"
                onPress={() => {
                  void Linking.openURL(GITHUB_URL).catch(() => undefined);
                }}
              >
                {t('connect.disclosure.githubLink')}
              </Text>
              {'\n'}
              {t('connect.disclosure.login')}
              {'\n'}
              {t('connect.disclosure.localData')}
              {'\n'}
              {t('connect.disclosure.liveFetchRisk')}
              {'\n'}
              {t('connect.disclosure.archive')}
            </Text>
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: C.bg,
    justifyContent: 'center',
    padding: S.pad,
  },
  bekle: { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  h: { color: C.text, fontSize: 17, fontWeight: '800', marginBottom: 8, textAlign: 'center' },
  p: { color: C.sub, fontSize: 13, lineHeight: 20 },
  account: { color: C.text, fontWeight: '700', textAlign: 'center', marginBottom: 8 },
  big: { color: C.text, fontSize: 30, fontWeight: '900' },
  note: {
    backgroundColor: C.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.border,
    maxHeight: 205,
  },
  noteScroll: { flexGrow: 0 },
  noteContent: { padding: 12 },
  noteTxt: { color: C.sub, fontSize: 11.5, lineHeight: 16, textAlign: 'left' },
  noteLink: { color: C.pink, textDecorationLine: 'underline', fontWeight: '700' },
});
