import { strFromU8, unzipSync } from 'fflate';

import { type Bucket, EMPTY_DATA, type IgUser, type SnapshotData } from '../types';

/** Dosya adından hangi kovaya ait olduğunu bulan eşleşmeler. */
const MATCHERS: { re: RegExp; bucket: Bucket }[] = [
  { re: /^followers(_\d+)?\.(json|html)$/, bucket: 'followers' },
  { re: /^following(_\d+)?\.(json|html)$/, bucket: 'following' },
  { re: /^pending_follow_requests(_\d+)?\.(json|html)$/, bucket: 'pendingSent' },
  { re: /^follow_requests_you.{0,3}ve_received(_\d+)?\.(json|html)$/, bucket: 'requestsReceived' },
  { re: /^recently_unfollowed_(profiles|accounts)(_\d+)?\.(json|html)$/, bucket: 'recentlyUnfollowed' },
  { re: /^close_friends(_\d+)?\.(json|html)$/, bucket: 'closeFriends' },
  { re: /^blocked_(profiles|accounts)(_\d+)?\.(json|html)$/, bucket: 'blocked' },
];

/** connections.json (2020 öncesi çıktılar) */
const LEGACY_CONNECTIONS = /^connections\.json$/;

/** instagram.com/... altında kullanıcı adı olmayan yollar */
const NOT_USERNAMES = new Set([
  'p', 'reel', 'reels', 'stories', 'explore', 'accounts', 'directory', 'about',
  'legal', 'developer', 'privacy', 'terms', 'help', 'direct', 'tv', 's', 'web',
  'challenge', 'oauth', 'graphql', 'emails', 'download',
]);

/** Eski sürümlerin `/_u/ad` adresinden yanlışlıkla ürettiği, var olmayan hesap. */
const HAYALET = '_u';

export type ParseResult = {
  data: SnapshotData;
  /** hangi kovalar gerçekten dosyadan geldi */
  found: Bucket[];
  /** adından tür anlaşılamayan dosyalar — kullanıcıya sorulur */
  unknown: { name: string; users: IgUser[] }[];
  /** taranan dosya adları (hata ayıklama / bilgi) */
  scanned: string[];
  /** kova başına, dosyada olup kullanıcı adı çıkarılamayan kayıt sayısı */
  unread: Partial<Record<Bucket, number>>;
};

const basename = (p: string) => {
  const clean = p.replace(/\\/g, '/');
  const i = clean.lastIndexOf('/');
  const name = (i === -1 ? clean : clean.slice(i + 1)).toLowerCase();
  // aynı dosya iki kez indirilince: "following (1).json"
  return name.replace(/\s*\(\d+\)(?=\.[a-z]+$)/, '');
};

/** Arşivdeki Threads klasörü ayrı bir ağdır; takipçileri Instagram listesine karışmaz. */
const isThreads = (p: string) =>
  p.replace(/\\/g, '/').split('/').slice(0, -1).some((d) => /^threads$/i.test(d));

const bucketFor = (name: string): Bucket | null => {
  const b = basename(name);
  for (const m of MATCHERS) if (m.re.test(b)) return m.bucket;
  return null;
};

const isInteresting = (name: string) => {
  const b = basename(name);
  if (b.startsWith('.') || /(^|\/)__macosx\//i.test(name) || isThreads(name)) return false;
  return bucketFor(name) !== null || LEGACY_CONNECTIONS.test(b);
};

/** Profil adresinden kullanıcı adı. 2026 arşivleri `instagram.com/_u/ad` biçimini de kullanıyor. */
const usernameFromHref = (href: unknown): string => {
  if (typeof href !== 'string') return '';
  const m = href.match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/(?:_u\/)?([^/?#"'\s]+)/i);
  if (!m) return '';
  let name = m[1];
  try {
    name = decodeURIComponent(name);
  } catch {
    // bozuk kaçış dizisi: olduğu gibi denenir
  }
  const u = cleanUsername(name);
  return u === HAYALET || NOT_USERNAMES.has(u.toLowerCase()) ? '' : u;
};

const cleanUsername = (raw: unknown): string => {
  if (typeof raw !== 'string') return '';
  const v = raw.trim().replace(/^@/, '');
  if (!v || v.length > 60) return '';
  // Instagram kullanıcı adı: harf, rakam, nokta, alt çizgi
  return /^[A-Za-z0-9._]+$/.test(v) ? v : '';
};

/**
 * Etiketli kayıt (URL, Ad, Kullanıcı adı). Etiketler hesabın dilinde yazılır; İngilizce
 * etiket yoksa sıraya güvenilir: kullanıcı adı hep sondadır. URL, kişinin biyografi
 * bağlantısıdır (başka bir hesaba gidebilir), kullanıcı adı kaynağı sayılmaz.
 */
function usernameFromLabels(rows: { label: string; value: string }[]): string {
  const row = rows.find((r) => r.label.trim().toLowerCase() === 'username') ?? rows[rows.length - 1];
  return row ? cleanUsername(row.value) : '';
}

/** Instagram JSON çıktısındaki tek bir kayıt -> IgUser */
function entryToUser(e: any): IgUser | null {
  if (typeof e === 'string') {
    const u = cleanUsername(e);
    return u ? { u } : null;
  }
  if (!e || typeof e !== 'object') return null;

  if (Array.isArray(e.label_values)) {
    const u = usernameFromLabels(
      e.label_values.map((r: any) => ({ label: String(r?.label ?? ''), value: String(r?.value ?? '') }))
    );
    if (!u) return null;
    return { u, t: typeof e.timestamp === 'number' && e.timestamp > 0 ? e.timestamp : undefined };
  }

  const sld = Array.isArray(e.string_list_data) ? e.string_list_data : null;
  if (sld && sld.length) {
    const first = sld[0] ?? {};
    const u =
      cleanUsername(first.value) || cleanUsername(e.title) || usernameFromHref(first.href);
    if (u) {
      const t = typeof first.timestamp === 'number' && first.timestamp > 0 ? first.timestamp : undefined;
      return { u, t };
    }
  }
  const fromTitle = cleanUsername(e.title);
  if (fromTitle) return { u: fromTitle };
  const fromHref = usernameFromHref(e.href);
  if (fromHref) return { u: fromHref };
  return null;
}

type Extracted = { users: IgUser[]; unread: number };

/** Bir JSON gövdesinden hesap listesi çıkarır (dizi ya da relationships_* sarmalayıcı). */
function extractUsers(json: any): Extracted {
  if (Array.isArray(json)) {
    const users = json.map(entryToUser).filter(Boolean) as IgUser[];
    return { users, unread: json.length - users.length };
  }
  if (json && typeof json === 'object') {
    // relationships_following / relationships_followers / ...
    const keys = Object.keys(json);
    const relKey = keys.find((k) => k.startsWith('relationships_') && Array.isArray(json[k]));
    if (relKey) return extractUsers(json[relKey]);
    const anyArray = keys.find((k) => Array.isArray(json[k]));
    if (anyArray) return extractUsers(json[anyArray]);
  }
  return { users: [], unread: 0 };
}

/** 2020 öncesi connections.json: { followers: {kullanici: tarih}, following: {...} } */
function parseLegacyConnections(json: any, into: SnapshotData, found: Set<Bucket>) {
  const map: Record<string, Bucket> = {
    followers: 'followers',
    following: 'following',
    close_friends: 'closeFriends',
    blocked_users: 'blocked',
    follow_requests_sent: 'pendingSent',
  };
  for (const [key, bucket] of Object.entries(map)) {
    const node = json?.[key];
    if (!node) continue;
    const users: IgUser[] = [];
    if (Array.isArray(node)) {
      for (const v of node) {
        const u = cleanUsername(v);
        if (u) users.push({ u });
      }
    } else if (typeof node === 'object') {
      for (const [name, date] of Object.entries(node)) {
        const u = cleanUsername(name);
        if (!u) continue;
        const ms = typeof date === 'string' ? Date.parse(date) : NaN;
        users.push({ u, t: Number.isNaN(ms) ? undefined : Math.floor(ms / 1000) });
      }
    }
    if (users.length) {
      into[bucket] = into[bucket].concat(users);
      found.add(bucket);
    }
  }
}

/**
 * HTML çıktısından kullanıcı adlarını toplar. Takipçi ve takip dosyaları profil bağlantısı,
 * diğerleri (bekleyen istekler, yakın arkadaşlar…) kayıt başına bir etiket tablosu taşır.
 */
function parseHtmlUsers(html: string): IgUser[] {
  const tables = html.match(/<table[\s\S]*?<\/table>/gi) ?? [];
  const fromTables: IgUser[] = [];
  for (const table of tables) {
    const cells = table.split(/<[^>]*>/).map((x) => x.trim()).filter(Boolean);
    const i = cells.findIndex((c) => c.toLowerCase() === 'username');
    const u = cleanUsername(i >= 0 ? cells[i + 1] : cells.length > 1 ? cells[cells.length - 1] : '');
    if (u) fromTables.push({ u });
  }
  if (fromTables.length) return dedupe(fromTables);

  const out: IgUser[] = [];
  const seen = new Set<string>();
  const re = /href=["'](https?:\/\/(?:www\.)?instagram\.com\/[^"']+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const u = usernameFromHref(m[1]);
    if (!u) continue;
    const k = u.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ u });
  }
  return out;
}

type RawFile = { name: string; bytes: Uint8Array };

const sniff = (name: string, bytes: Uint8Array): 'zip' | 'json' | 'html' | 'unknown' => {
  const n = name.toLowerCase();
  if (n.endsWith('.zip')) return 'zip';
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) return 'zip';
  if (n.endsWith('.json')) return 'json';
  if (n.endsWith('.html') || n.endsWith('.htm')) return 'html';
  // ilk boşluk olmayan karakter
  for (let i = 0; i < Math.min(bytes.length, 512); i++) {
    const c = bytes[i];
    if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d || c === 0xef || c === 0xbb || c === 0xbf) continue;
    if (c === 0x7b || c === 0x5b) return 'json'; // { veya [
    if (c === 0x3c) return 'html'; // <
    break;
  }
  return 'unknown';
};

/** Seçilen dosyalardan tek bir anlık görüntü üretir. */
export function parseFiles(files: RawFile[]): ParseResult {
  const data = EMPTY_DATA();
  const found = new Set<Bucket>();
  const unknown: { name: string; users: IgUser[] }[] = [];
  const scanned: string[] = [];
  const unread: Partial<Record<Bucket, number>> = {};

  const addText = (name: string, text: string, kind: 'json' | 'html') => {
    scanned.push(name);
    const bucket = bucketFor(name);
    if (kind === 'html') {
      const users = parseHtmlUsers(text);
      if (!users.length) return;
      if (bucket) {
        data[bucket] = data[bucket].concat(users);
        found.add(bucket);
      } else {
        unknown.push({ name, users });
      }
      return;
    }
    let json: any;
    try {
      json = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      return;
    }
    if (LEGACY_CONNECTIONS.test(basename(name))) {
      parseLegacyConnections(json, data, found);
      return;
    }
    // dosya adı bilinmiyorsa gövdedeki anahtardan çıkar
    let target = bucket;
    if (!target && json && typeof json === 'object' && !Array.isArray(json)) {
      const k = Object.keys(json).find((x) => x.startsWith('relationships_'));
      if (k === 'relationships_followers') target = 'followers';
      else if (k === 'relationships_following') target = 'following';
      else if (k === 'relationships_follow_requests_sent') target = 'pendingSent';
      else if (k === 'relationships_follow_requests_received') target = 'requestsReceived';
      else if (k === 'relationships_unfollowed_users') target = 'recentlyUnfollowed';
      else if (k === 'relationships_close_friends') target = 'closeFriends';
      else if (k === 'relationships_blocked_users') target = 'blocked';
    }
    const { users, unread: okunmayan } = extractUsers(json);
    if (target && okunmayan) unread[target] = (unread[target] ?? 0) + okunmayan;
    if (!users.length) return;
    if (target) {
      data[target] = data[target].concat(users);
      found.add(target);
    } else {
      unknown.push({ name, users });
    }
  };

  for (const f of files) {
    const kind = sniff(f.name, f.bytes);
    if (kind === 'zip') {
      const entries = unzipSync(f.bytes, { filter: (e) => isInteresting(e.name) });
      const names = Object.keys(entries);
      if (!names.length) {
        throw new ZipContentError(f.name);
      }
      for (const name of names) {
        const b = basename(name);
        const k: 'json' | 'html' = b.endsWith('.html') || b.endsWith('.htm') ? 'html' : 'json';
        addText(name, strFromU8(entries[name]), k);
      }
    } else if (kind === 'json' || kind === 'html') {
      addText(f.name, strFromU8(f.bytes), kind);
    } else {
      scanned.push(f.name);
    }
  }

  // her kovada tekilleştir
  for (const key of Object.keys(data) as Bucket[]) data[key] = dedupe(data[key]);

  return { data, found: [...found], unknown, scanned, unread };
}

export class ZipContentError extends Error {
  constructor(public fileName: string) {
    super('zip-content');
  }
}

/** Aynı kullanıcı adını teke indirir, en eski zaman damgasını korur. */
export function dedupe(users: IgUser[]): IgUser[] {
  const map = new Map<string, IgUser>();
  for (const u of users) {
    const k = u.u.toLowerCase();
    const prev = map.get(k);
    if (!prev) map.set(k, u);
    else if (u.t && (!prev.t || u.t < prev.t)) map.set(k, { ...prev, t: u.t });
  }
  return [...map.values()];
}

/**
 * 1.3.14 ve öncesinin kaydettiği görüntüleri onarır: takip listesi `_u` adlı tek hesaba
 * çökmüş olabilir. Gerçek adlar kayıtta olmadığından liste eksik işaretlenir.
 */
export function repairSnapshot(data: SnapshotData): SnapshotData {
  const out = { ...data };
  const eksik = new Set<Bucket>(data.eksik ?? []);
  for (const key of Object.keys(EMPTY_DATA()) as Bucket[]) {
    const temiz = data[key].filter((x) => x.u !== HAYALET);
    if (temiz.length === data[key].length) continue;
    out[key] = temiz;
    eksik.add(key);
  }
  if (eksik.size) out.eksik = [...eksik];
  return out;
}

const YIL_SN = 366 * 24 * 60 * 60;
/** Bundan az tarihli kayıtta aralık hakkında bir şey söylenmez. */
const ARALIK_EN_AZ = 20;

/**
 * Instagram arşivi varsayılan olarak yalnız son bir yılı verir; eski takipçiler dosyada
 * olmayınca seni takip edenler "takip etmiyor" görünür. Bütün tarihler bir yıla sığıyorsa true.
 */
export function looksDateLimited(data: SnapshotData): boolean {
  let en = Infinity;
  let son = 0;
  let sayi = 0;
  for (const x of [...data.followers, ...data.following]) {
    if (!x.t) continue;
    sayi++;
    if (x.t < en) en = x.t;
    if (x.t > son) son = x.t;
  }
  return sayi >= ARALIK_EN_AZ && son - en <= YIL_SN;
}

/** Beklenen sayıya göre liste belirgin eksik mi? Kapatılmış hesaplar için küçük pay bırakılır. */
export function looksPartial(got: number, expected: number | null | undefined): boolean {
  return typeof expected === 'number' && expected - got > Math.max(5, expected * 0.05);
}
