import { LinearGradient } from 'expo-linear-gradient';
import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { CATEGORIES } from '../lib/analyze';
import type { Analysis } from '../lib/analyze';
import { goreceli, sayi, tarihSaat } from '../lib/fmt';
import { C, GRADIENT, S } from '../theme';
import type { CatKey, SnapshotMeta } from '../types';
import { PremiumButton } from '../ui/PremiumButton';
import { Footer } from '../ui/Credit';
import { Btn, Card, Row } from '../ui/kit';
import { ILERI_OK } from '../ui/yon';

type Props = {
  topInset: number;
  onPremium: () => void;
  premiumActive: boolean;
  meta: SnapshotMeta | null;
  prevMeta: SnapshotMeta | null;
  analysis: Analysis | null;
  /** Kayıtta liste eksik olduğu için gösterilemeyen kategoriler. */
  kilitli: Set<CatKey>;
  busy: boolean;
  onImport: () => void;
  onConnect: () => void;
  onOpenCat: (k: CatKey) => void;
  /** Bu liste açılmadan önce ödüllü reklam gösterilecek mi (kartta işaret için). */
  listeReklamli: (k: CatKey) => boolean;
  onHelp: () => void;
  /** Örnek veri modunu açar; yalnız iOS'ta ve örnek kapalıyken verilir (Android'de hep undefined). */
  onSample?: () => void;
};

function Stat({ label, value, color }: { label: string; value: number | null; color: string }) {
  return (
    <View style={st.stat}>
      <Text style={[st.statValue, { color }]}>{value === null ? '–' : sayi(value)}</Text>
      <Text style={st.statLabel} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

function CatCard({
  icon,
  title,
  desc,
  count,
  color,
  onPress,
  locked,
  reklamli,
}: {
  icon: string;
  title: string;
  desc: string;
  count: number;
  color: string;
  onPress: () => void;
  locked?: boolean;
  reklamli?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Pressable
      onPress={locked ? undefined : onPress}
      style={({ pressed }) => [
        st.catCard,
        { opacity: locked ? 0.45 : pressed ? 0.75 : 1, borderColor: pressed ? color : C.border },
      ]}>
      <View style={[st.catIcon, { backgroundColor: `${color}22` }]}>
        <Text style={{ fontSize: 20 }}>{icon}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={st.catTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={st.catDesc} numberOfLines={2}>
          {desc}
        </Text>
      </View>
      <View style={st.catRight}>
        {reklamli && !locked ? (
          <View style={st.adBadge}>
            <Text style={st.adBadgeTxt}>{t('home.adBadge')}</Text>
          </View>
        ) : null}
        <Text style={[st.catCount, { color }]}>{locked ? '–' : sayi(count)}</Text>
        <Text style={st.chev}>{ILERI_OK}</Text>
      </View>
    </Pressable>
  );
}

export function Home({
  topInset,
  onPremium,
  premiumActive,
  meta,
  prevMeta,
  analysis,
  kilitli,
  busy,
  onImport,
  onConnect,
  onOpenCat,
  listeReklamli,
  onHelp,
  onSample,
}: Props) {
  const { t } = useTranslation();
  const hasData = !!analysis && !!meta;
  const sayisi = (k: CatKey) => (!analysis || kilitli.has(k) ? null : analysis[k].length);
  const ana = CATEGORIES.filter((c) =>
    ['lostFollowers', 'notFollowingBack', 'fans', 'newFollowers', 'mutual'].includes(c.key)
  );
  const digerler = CATEGORIES.filter((c) => !ana.includes(c));

  // Durum çubuğu şeridi: renkli başlık o alandan çıkarken belirir.
  const kayma = useRef(new Animated.Value(0)).current;
  const [baslikBoyu, setBaslikBoyu] = useState(0);
  const seritBasi = baslikBoyu - topInset;
  const seritOpakligi = kayma.interpolate({
    // S.pad sonunda ilk kart durum çubuğuna ulaşır; şerit o ana dek tam opak olur.
    inputRange: [seritBasi, seritBasi + S.pad],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const liste = (
    <Animated.ScrollView
      contentContainerStyle={{ paddingBottom: 32 }}
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={16}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: kayma } } }], {
        useNativeDriver: true,
      })}>
      <LinearGradient
        onLayout={(e) => setBaslikBoyu(e.nativeEvent.layout.height)}
        colors={GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[st.hero, { paddingTop: topInset + 26 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text style={[st.heroTitle, { flex: 1 }]}>{t('home.title')}</Text>
          <PremiumButton onPress={onPremium} active={premiumActive} />
        </View>
        <Text style={st.heroSub}>{t('home.subtitle')}</Text>

        {hasData ? (
          <View style={st.statRow}>
            <Stat label={t('home.stats.followers')} value={sayisi('followers')} color="#fff" />
            <Stat label={t('home.stats.following')} value={sayisi('following')} color="#fff" />
            <Stat label={t('home.stats.mutual')} value={sayisi('mutual')} color="#fff" />
            <Stat
              label={t('home.stats.notFollowingBack')}
              value={sayisi('notFollowingBack')}
              color="#fff"
            />
          </View>
        ) : null}
      </LinearGradient>

      <View style={{ padding: S.pad, gap: S.gap }}>
        {!hasData ? (
          <Card>
            <Text style={st.cardTitle}>{t('home.noData.title')}</Text>
            <Text style={st.cardText}>
              <Text style={st.bold}>{t('home.noData.fastLabel')}</Text>
              {t('home.noData.fastText')}
              {'\n'}
              <Text style={st.bold}>{t('home.noData.safeLabel')}</Text>
              {t('home.noData.safeText')}
            </Text>
            <View style={{ height: 14 }} />
            <Btn label={t('common.connectInstagram')} icon="⚡" onPress={onConnect} />
            <View style={{ height: 8 }} />
            <Btn
              label={t('common.pickArchiveFile')}
              icon="📂"
              kind="ghost"
              onPress={onImport}
              busy={busy}
            />
            <View style={{ height: 8 }} />
            <Btn label={t('home.noData.whatsTheDifference')} icon="❓" kind="ghost" onPress={onHelp} />
            {onSample ? (
              <>
                <View style={{ height: 8 }} />
                <Btn label={t('sample.button')} icon="🧪" kind="ghost" onPress={onSample} disabled={busy} />
                <Text style={st.sampleHint}>{t('sample.hint')}</Text>
              </>
            ) : null}
          </Card>
        ) : (
          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={st.metaTitle}>{t('home.lastAnalysis')}</Text>
                <Text style={st.metaLine}>{tarihSaat(meta.createdAt)}</Text>
                <Text style={st.metaFile} numberOfLines={1}>
                  {meta.source}
                </Text>
              </View>
              <View style={st.badge}>
                <Text style={st.badgeTxt}>{goreceli(meta.createdAt)}</Text>
              </View>
            </Row>
            {kilitli.size ? <Text style={st.missing}>{t('home.missingLists')}</Text> : null}
            <View style={st.sep} />
            {prevMeta ? (
              <Text style={st.compareTxt}>
                {t('home.compareWith')}
                <Text style={st.bold}>{tarihSaat(prevMeta.createdAt)}</Text>
                {t('home.compareWithSuffix')}
              </Text>
            ) : (
              <Text style={st.compareTxt}>
                {t('home.needSecondUploadPre')}
                <Text style={st.bold}>{t('home.needSecondUploadBold')}</Text>
                {t('home.needSecondUploadPost')}
              </Text>
            )}
            <View style={{ height: 14 }} />
            <Btn label={t('common.connectInstagram')} icon="⚡" onPress={onConnect} />
            <View style={{ height: 8 }} />
            <Btn
              label={t('common.pickArchiveFile')}
              icon="📂"
              kind="ghost"
              onPress={onImport}
              busy={busy}
            />
            {onSample ? (
              <>
                <View style={{ height: 8 }} />
                <Btn label={t('sample.button')} icon="🧪" kind="ghost" onPress={onSample} disabled={busy} />
              </>
            ) : null}
          </Card>
        )}

        {hasData ? (
          <>
            <Text style={st.sectionTitle}>{t('home.highlights')}</Text>
            {ana.map((c) => (
              <CatCard
                key={c.key}
                icon={c.icon}
                title={t(c.titleKey)}
                desc={t(c.descKey)}
                color={c.color}
                count={analysis[c.key].length}
                locked={kilitli.has(c.key) || (!!c.needsDiff && !prevMeta)}
                reklamli={listeReklamli(c.key)}
                onPress={() => onOpenCat(c.key)}
              />
            ))}

            <Text style={st.sectionTitle}>{t('home.otherLists')}</Text>
            {digerler
              .filter((c) => analysis[c.key].length > 0 || (!!c.needsDiff && !!prevMeta))
              .map((c) => (
                <CatCard
                  key={c.key}
                  icon={c.icon}
                  title={t(c.titleKey)}
                  desc={t(c.descKey)}
                  color={c.color}
                  count={analysis[c.key].length}
                  locked={kilitli.has(c.key)}
                  reklamli={listeReklamli(c.key)}
                  onPress={() => onOpenCat(c.key)}
                />
              ))}
          </>
        ) : null}

        <View style={{ height: 8 }} />
        <Footer />
      </View>
    </Animated.ScrollView>
  );

  return (
    <View style={{ flex: 1 }}>
      {liste}
      {topInset > 0 && baslikBoyu > 0 ? (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[st.ustSerit, { height: topInset, opacity: seritOpakligi }]}
        />
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  ustSerit: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: C.bg },
  hero: { paddingBottom: 22, paddingHorizontal: S.pad },
  heroTitle: { color: '#fff', fontSize: 26, fontWeight: '900', letterSpacing: -0.5 },
  heroSub: { color: 'rgba(255,255,255,0.88)', fontSize: 13, marginTop: 6, lineHeight: 18 },
  statRow: {
    flexDirection: 'row',
    marginTop: 18,
    backgroundColor: 'rgba(0,0,0,0.22)',
    borderRadius: 14,
    paddingVertical: 12,
  },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  statValue: { fontSize: 19, fontWeight: '900' },
  statLabel: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 10,
    marginTop: 4,
    textAlign: 'center',
    lineHeight: 13,
  },
  cardTitle: { color: C.text, fontSize: 17, fontWeight: '800', marginBottom: 8 },
  cardText: { color: C.sub, fontSize: 13, lineHeight: 20 },
  bold: { color: C.text, fontWeight: '700' },
  metaTitle: { color: C.dim, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  metaLine: { color: C.text, fontSize: 15, fontWeight: '700', marginTop: 4 },
  missing: { color: C.orange, fontSize: 12, lineHeight: 18, marginTop: 10 },
  metaFile: { color: C.sub, fontSize: 12, marginTop: 2 },
  badge: {
    backgroundColor: C.cardAlt,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginLeft: 8,
  },
  badgeTxt: { color: C.sub, fontSize: 11, fontWeight: '600' },
  sep: { height: 1, backgroundColor: C.border, marginVertical: 12 },
  compareTxt: { color: C.sub, fontSize: 12.5, lineHeight: 19 },
  sampleHint: { color: C.dim, fontSize: 11.5, lineHeight: 16, marginTop: 6, textAlign: 'center' },
  sectionTitle: {
    color: C.dim,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 10,
    marginBottom: 2,
  },
  catCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: C.card,
    borderRadius: S.radius,
    borderWidth: 1,
    borderColor: C.border,
    padding: 14,
  },
  catIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  catTitle: { color: C.text, fontSize: 15, fontWeight: '700' },
  catDesc: { color: C.sub, fontSize: 11.5, marginTop: 3, lineHeight: 16 },
  catRight: { alignItems: 'center', flexDirection: 'row', gap: 4 },
  catCount: { fontSize: 17, fontWeight: '900' },
  adBadge: {
    backgroundColor: C.cardAlt,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 3,
    marginRight: 4,
  },
  adBadgeTxt: { color: C.sub, fontSize: 10, fontWeight: '700' },
  chev: { color: C.dim, fontSize: 22, marginTop: -2 },
});
