/** Instagram veri çıktısındaki tek bir hesap. */
export type IgUser = {
  /** kullanıcı adı (göründüğü hali) */
  u: string;
  /** unix saniye — takip başlangıç zamanı (veri arşivinde var, canlı çekimde yok) */
  t?: number;
  /** görünen ad (canlı çekimde var, veri arşivinde yok) */
  n?: string;
  /** profil fotoğrafı adresi — imzalıdır, kısa ömürlüdür; indirilip önbelleğe alınır */
  p?: string;
};

/** Veri çıktısındaki dosya türleri. */
export type Bucket =
  | 'followers'
  | 'following'
  | 'pendingSent'
  | 'requestsReceived'
  | 'recentlyUnfollowed'
  | 'closeFriends'
  | 'blocked';

export type SnapshotData = Record<Bucket, IgUser[]> & {
  /** Hiç gelmeyen ya da güvenilmez listeler; bunlara dayanan karşılaştırma yapılmaz. */
  eksik?: Bucket[];
};

export type SnapshotMeta = {
  id: string;
  /** içe aktarma zamanı (unix ms) */
  createdAt: number;
  /** seçilen dosyanın adı */
  source: string;
  followers: number;
  following: number;
};

export const EMPTY_DATA = (): SnapshotData => ({
  followers: [],
  following: [],
  pendingSent: [],
  requestsReceived: [],
  recentlyUnfollowed: [],
  closeFriends: [],
  blocked: [],
});

export type CatKey =
  | 'notFollowingBack'
  | 'fans'
  | 'mutual'
  | 'lostFollowers'
  | 'newFollowers'
  | 'stoppedFollowing'
  | 'startedFollowing'
  | 'pendingSent'
  | 'requestsReceived'
  | 'recentlyUnfollowed'
  | 'closeFriends'
  | 'blocked'
  | 'followers'
  | 'following';

export type Category = {
  key: CatKey;
  /** i18n anahtarı — src/i18n/{tr,en}.json içindeki categories.<key>.title */
  titleKey: string;
  /** i18n anahtarı — categories.<key>.desc */
  descKey: string;
  icon: string;
  color: string;
  /** iki anlık görüntü karşılaştırması gerektirir */
  needsDiff?: boolean;
  /** i18n anahtarı — zaman damgası "ne zamandan beri" mi yoksa "takip etti" mi (categories.<key>.tsLabel) */
  tsLabelKey?: string;
};
