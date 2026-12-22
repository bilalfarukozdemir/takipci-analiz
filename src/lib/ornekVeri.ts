/**
 * Örnek veri modu (yalnız iOS; saf, testlenir).
 * Kurgusal hesaplarla iki anlık görüntü üretir; ekranlar bunu gerçek `analyze` yolundan geçirir.
 * Kullanıcı adlarında Instagram'ın kabul etmediği "-" var: hiçbiri gerçek bir hesaba denk gelemez.
 * Yalnız bellekte yaşar; bu modül depolamaya, ağa ya da yerel modüle dokunmaz.
 */
import type { IgUser, SnapshotData, SnapshotMeta } from '../types';

/** Mod yalnız iOS'ta açık; Android'de düğme hiç görünmez. */
export function ornekModAcik(platform: string): boolean {
  return platform === 'ios';
}

export const ORNEK_ON_EK = 'demo-';

export const ORNEK_ID = { simdiki: 'ornek:simdiki', onceki: 'ornek:onceki' } as const;

const GUN_SN = 86_400;
const ARALIK_MS = 7 * GUN_SN * 1000;

const KELIMELER = [
  'aurora', 'birch', 'cedar', 'dune', 'ember', 'fjord', 'glade', 'harbor', 'iris', 'juniper',
  'kelp', 'lagoon', 'meadow', 'nimbus', 'orchid', 'pebble', 'quartz', 'reef', 'sierra', 'tundra',
  'umber', 'vale', 'willow', 'yarrow', 'zephyr', 'acorn', 'bramble', 'cobalt', 'delta', 'echo',
  'fern', 'garnet', 'heath', 'indigo', 'jade', 'kestrel', 'lumen', 'maple', 'nectar', 'onyx',
  'prairie', 'quill', 'river', 'sorrel', 'thistle', 'upland', 'violet', 'wren',
];

/** Adları sırayla gruplara dağıtır; her grup bir kategoriyi doldurur. */
function gruplar() {
  let i = 0;
  const al = (n: number) => Array.from({ length: n }, () => `${ORNEK_ON_EK}${KELIMELER[i++]}`);
  return {
    /** iki görüntüde de karşılıklı */
    karsilikli: al(18),
    /** seni takip ediyor, sen etmiyorsun */
    hayran: al(6),
    /** sen takip ediyorsun, o etmiyor */
    takipEdilen: al(5),
    /** önceden takipçiydi, takipten çıktı; sen hâlâ takip ediyorsun */
    kaybedilen: al(3),
    /** iki görüntü arasında takip etmeye başladı */
    yeniTakipci: al(4),
    /** iki görüntü arasında senin bıraktıkların */
    birakilan: al(2),
    /** iki görüntü arasında senin takip etmeye başladıkların */
    yeniTakip: al(3),
    bekleyen: al(2),
    gelenIstek: al(2),
    engelli: al(1),
  };
}

export type OrnekGoruntuler = {
  onceki: SnapshotData;
  simdiki: SnapshotData;
  /** unix ms */
  oncekiZaman: number;
  simdikiZaman: number;
};

/** İki örnek anlık görüntü: yeni olan `simdi` anında, eski olan bir hafta önce. */
export function ornekGoruntuler(simdi: number): OrnekGoruntuler {
  const g = gruplar();
  const oncekiZaman = simdi - ARALIK_MS;
  const oncekiSn = Math.floor(oncekiZaman / 1000);
  // Eskiler önceki görüntüden günler önce, yeniler iki görüntü arasında takip etmiş görünür.
  const eski = (liste: string[], kayma = 0): IgUser[] =>
    liste.map((u, k) => ({ u, t: oncekiSn - ((k + kayma) * 5 + 3) * GUN_SN }));
  const yeni = (liste: string[]): IgUser[] =>
    liste.map((u, k) => ({ u, t: oncekiSn + (k + 1) * GUN_SN }));

  const onceki: SnapshotData = {
    followers: [...eski(g.karsilikli), ...eski(g.hayran, 18), ...eski(g.kaybedilen, 24)],
    following: [
      ...eski(g.karsilikli),
      ...eski(g.takipEdilen, 27),
      ...eski(g.kaybedilen, 24),
      ...eski(g.birakilan, 32),
    ],
    pendingSent: eski(g.bekleyen),
    requestsReceived: [],
    recentlyUnfollowed: [],
    closeFriends: eski(g.karsilikli.slice(0, 3)),
    blocked: eski(g.engelli),
  };

  const simdiki: SnapshotData = {
    followers: [...eski(g.karsilikli), ...eski(g.hayran, 18), ...yeni(g.yeniTakipci)],
    following: [
      ...eski(g.karsilikli),
      ...eski(g.takipEdilen, 27),
      ...eski(g.kaybedilen, 24),
      ...yeni(g.yeniTakip),
    ],
    pendingSent: eski(g.bekleyen),
    requestsReceived: yeni(g.gelenIstek),
    recentlyUnfollowed: yeni(g.birakilan),
    closeFriends: eski(g.karsilikli.slice(0, 3)),
    blocked: eski(g.engelli),
  };

  return { onceki, simdiki, oncekiZaman, simdikiZaman: simdi };
}

/** Örnek modun bellekteki durumu: kayıt listesi, veriler ve seçili karşılaştırma. */
export type OrnekOturum = {
  /** en yeni en başta (listSnapshots ile aynı sıra) */
  metas: SnapshotMeta[];
  veri: Record<string, SnapshotData>;
  currentId: string | null;
  prevId: string | null;
};

/** `kaynak`: kayıt kartında dosya adı yerine görünen metin (ör. "Örnek veri"). */
export function ornekOturum(simdi: number, kaynak: string): OrnekOturum {
  const { onceki, simdiki, oncekiZaman, simdikiZaman } = ornekGoruntuler(simdi);
  const meta = (id: string, createdAt: number, d: SnapshotData): SnapshotMeta => ({
    id,
    createdAt,
    source: kaynak,
    followers: d.followers.length,
    following: d.following.length,
  });
  return {
    metas: [
      meta(ORNEK_ID.simdiki, simdikiZaman, simdiki),
      meta(ORNEK_ID.onceki, oncekiZaman, onceki),
    ],
    veri: { [ORNEK_ID.simdiki]: simdiki, [ORNEK_ID.onceki]: onceki },
    currentId: ORNEK_ID.simdiki,
    prevId: ORNEK_ID.onceki,
  };
}
