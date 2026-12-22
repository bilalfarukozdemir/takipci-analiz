// Satın alma onayı: PURCHASED + onaysız alım onaylanır, PENDING onaylanmaz/sahiplik vermez, hata yutulmaz.
const test = require('node:test');
const assert = require('node:assert/strict');

const yukle = () => import('../src/lib/satinAlmaOnay.ts');
const A = (o) => ({ productId: 'remove_ads', purchaseState: 'purchased', isAcknowledgedAndroid: false, ...o });

test('sahiplik yalnız purchased alımdan gelir', async () => {
  const { sahiplikVarMi } = await yukle();
  assert.equal(sahiplikVarMi([A({ purchaseState: 'pending' })], 'remove_ads'), false);
  assert.equal(sahiplikVarMi([A({ productId: 'x' })], 'remove_ads'), false);
  assert.equal(sahiplikVarMi([A()], 'remove_ads'), true);
});

test('onaysız purchased alım onaylanır; onaylı ve pending atlanır', async () => {
  const { onaylanmamislariOnayla } = await yukle();
  const cagri = [];
  const liste = [A({ id: 1 }), A({ id: 2, isAcknowledgedAndroid: true }), A({ id: 3, purchaseState: 'pending' })];
  const n = await onaylanmamislariOnayla(liste, 'remove_ads', async (s) => void cagri.push(s.id));
  assert.deepEqual(cagri, [1]);
  assert.equal(n, 1);
});

test('onay hatası loglanır, atlanmaz; sonraki geçişte tekrar denenir', async () => {
  const { onaylanmamislariOnayla } = await yukle();
  const loglar = [];
  let deneme = 0;
  const onayla = async () => {
    if (++deneme === 1) throw new Error('ag');
  };
  const liste = [A()];
  assert.equal(await onaylanmamislariOnayla(liste, 'remove_ads', onayla, (h) => loglar.push(h)), 0);
  assert.equal(loglar.length, 1);
  assert.equal(await onaylanmamislariOnayla(liste, 'remove_ads', onayla, (h) => loglar.push(h)), 1);
  assert.equal(deneme, 2);
});

// iOS işlemi: isAcknowledgedAndroid yok, transactionId var.
const I = (o) => ({ productId: 'remove_ads', purchaseState: 'purchased', transactionId: 't1', ...o });

test('tarama: Android onaysızları bugünkü gibi onaylar, iOS hiçbir işlemi bitirmez', async () => {
  const { taramadaOnayla, onaylanmamislariOnayla } = await yukle();
  const liste = [A({ id: 1 }), A({ id: 2, isAcknowledgedAndroid: true }), A({ id: 3, purchaseState: 'pending' })];
  const android = [];
  const eski = [];
  assert.equal(await taramadaOnayla('android', liste, 'remove_ads', async (s) => void android.push(s.id)), 1);
  await onaylanmamislariOnayla(liste, 'remove_ads', async (s) => void eski.push(s.id));
  assert.deepEqual(android, eski);
  const ios = [];
  const iosListe = [I(), I({ transactionId: 't2' })];
  assert.equal(await taramadaOnayla('ios', iosListe, 'remove_ads', async (s) => void ios.push(s)), 0);
  assert.deepEqual(ios, []);
});

test('iOS sahiplik taraması: etkin hak sahiplik verir, iade edilen düşer', async () => {
  const { sahiplikVarMi } = await yukle();
  assert.equal(sahiplikVarMi([I()], 'remove_ads'), true);
  assert.equal(sahiplikVarMi([I({ revocationDateIOS: 1_700_000_000_000 })], 'remove_ads'), false);
  assert.equal(sahiplikVarMi([], 'remove_ads'), false);
  assert.equal(sahiplikVarMi([I({ purchaseState: 'pending' })], 'remove_ads'), false);
});

test('iOS yarım kalan işlem: purchased olan bir kez bitirilir, pending ve başka ürün atlanır', async () => {
  const { yarimKalanlariBitir } = await yukle();
  const bitirilenler = new Set();
  const cagri = [];
  const bitir = async (s) => void cagri.push(s.transactionId);
  const kuyruk = [I(), I({ transactionId: 't2', purchaseState: 'pending' }), I({ transactionId: 't3', productId: 'x' })];
  assert.equal(await yarimKalanlariBitir(kuyruk, 'remove_ads', bitir, bitirilenler), 1);
  // Aynı oturumda ikinci tarama (ör. Geri yükle) aynı işlemi yeniden bitirmez.
  assert.equal(await yarimKalanlariBitir(kuyruk, 'remove_ads', bitir, bitirilenler), 0);
  assert.deepEqual(cagri, ['t1']);
});

test('iOS yarım kalan işlem: bitirme hatası loglanır, işlem bırakılır ve sonra yeniden denenir', async () => {
  const { yarimKalanlariBitir } = await yukle();
  const bitirilenler = new Set();
  const loglar = [];
  let deneme = 0;
  const bitir = async () => {
    if (++deneme === 1) throw new Error('storekit');
  };
  assert.equal(await yarimKalanlariBitir([I()], 'remove_ads', bitir, bitirilenler, (h) => loglar.push(h)), 0);
  assert.equal(loglar.length, 1);
  assert.equal(bitirilenler.has('t1'), false);
  assert.equal(await yarimKalanlariBitir([I()], 'remove_ads', bitir, bitirilenler, (h) => loglar.push(h)), 1);
  assert.equal(deneme, 2);
});

test('iOS dinleyici ve açılış taraması aynı işlemi iki kez bitirmez', async () => {
  const { bitirmeyiUstlen, bitirmeyiBirak, yarimKalanlariBitir } = await yukle();
  const bitirilenler = new Set();
  // Dinleyici önce üstlenir (gelen doğrulanmış alım).
  assert.equal(bitirmeyiUstlen(bitirilenler, I()), true);
  assert.equal(bitirmeyiUstlen(bitirilenler, I()), false);
  const cagri = [];
  assert.equal(await yarimKalanlariBitir([I()], 'remove_ads', async (s) => void cagri.push(s), bitirilenler), 0);
  assert.deepEqual(cagri, []);
  // Dinleyicideki bitirme başarısızsa bırakılır, tarama yeniden dener.
  bitirmeyiBirak(bitirilenler, I());
  assert.equal(await yarimKalanlariBitir([I()], 'remove_ads', async (s) => void cagri.push(s), bitirilenler), 1);
  // transactionId yoksa id kullanılır; kimliksiz işlem ayırt edilemez.
  assert.equal(bitirmeyiUstlen(bitirilenler, { id: 'x1' }), true);
  assert.equal(bitirmeyiUstlen(bitirilenler, { id: 'x1' }), false);
  assert.equal(bitirmeyiUstlen(bitirilenler, {}), true);
  assert.equal(bitirmeyiUstlen(bitirilenler, {}), true);
});

test('ön plan taraması en çok dakikada bir', async () => {
  const { taramaZamaniGeldiMi } = await yukle();
  assert.equal(taramaZamaniGeldiMi(1000, 0), true);
  assert.equal(taramaZamaniGeldiMi(30_000, 1000), false);
  assert.equal(taramaZamaniGeldiMi(61_000, 1000), true);
});

test('iOS iade bildirimi yeni alım sayılmaz; Android alımı iade görünmez', async () => {
  const { iadeEdildiMi } = await yukle();
  assert.equal(iadeEdildiMi({ purchaseState: 'purchased', revocationDateIOS: 1 }), true);
  assert.equal(iadeEdildiMi({ purchaseState: 'purchased', revocationDateIOS: null }), false);
  assert.equal(iadeEdildiMi(A()), false);
});

test('sahiplik okuması: Android bugünkü gibi; iOS iadeyi düşürür, eskimiş okumayı yok sayar', async () => {
  const { okunanSahiplik } = await yukle();
  for (const guncel of [true, false]) {
    assert.equal(okunanSahiplik('android', 'yukleme', false, guncel), false);
    assert.equal(okunanSahiplik('android', 'yukleme', true, guncel), true);
    assert.equal(okunanSahiplik('android', 'on-plan', false, guncel), null);
    assert.equal(okunanSahiplik('android', 'on-plan', true, guncel), true);
  }
  assert.equal(okunanSahiplik('ios', 'on-plan', false, true), false);
  assert.equal(okunanSahiplik('ios', 'yukleme', false, false), null);
  assert.equal(okunanSahiplik('ios', 'on-plan', false, false), null);
});
