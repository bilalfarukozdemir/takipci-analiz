/**
 * Dil dosyasındaki üst düzey `ios` nesnesini platforma göre uygular (saf).
 * iOS'ta `ios` altındaki metinler tabanın üstüne derin birleşir; diziler
 * (`help.faq`) indeks indeks birleşir, boş `{}` öğe tabanı olduğu gibi bırakır.
 * Her platformda `ios` anahtarı sonuçtan çıkarılır; girdi değiştirilmez.
 */

type Nesne = Record<string, unknown>;

const nesneMi = (v: unknown): v is Nesne => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `ust`'ü `taban`ın üstüne yazar; ikisini de değiştirmeden yeni değer döner. */
export function ustuneYaz(taban: unknown, ust: unknown): unknown {
  if (ust === undefined) return taban;
  if (Array.isArray(taban) && Array.isArray(ust)) {
    return taban.map((v, i) => (i < ust.length ? ustuneYaz(v, ust[i]) : v));
  }
  if (nesneMi(taban) && nesneMi(ust)) {
    const out: Nesne = { ...taban };
    for (const [k, v] of Object.entries(ust)) out[k] = ustuneYaz(taban[k], v);
    return out;
  }
  return ust;
}

/** i18next'e verilecek kaynak: iOS'ta `ios` üstüne yazılmış, her yerde `ios`suz. */
export function platformKaynagi<T extends object>(kaynak: T, platform: string): Omit<T, 'ios'> {
  const { ios, ...taban } = kaynak as T & { ios?: unknown };
  if (platform !== 'ios' || ios === undefined) return taban;
  return ustuneYaz(taban, ios) as Omit<T, 'ios'>;
}
