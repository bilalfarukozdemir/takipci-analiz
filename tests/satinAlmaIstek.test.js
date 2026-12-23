// Satın alma isteği ve sonuç eşlemesi: Android bugünkü gibi, iOS'ta apple.sku, iptal sessiz, Ask to Buy hata değil, geri yükleme.
const test = require('node:test');
const assert = require('node:assert/strict');

const yukle = () => import('../src/lib/satinAlmaIstek.ts');
// expo-iap 5.4.1 build/index.js normalizeRequestProps: iOS yalnız request.apple, Android yalnız request.google okur.
const platformaGiden = (istek, platform) => (platform === 'ios' ? istek.request.apple : istek.request.google);

test('istek: Android payload’u eski istekle derin eşit', async () => {
  const { satinAlmaIstegi } = await yukle();
  const eski = { request: { google: { skus: ['remove_ads'] } }, type: 'in-app' };
  const yeni = satinAlmaIstegi('remove_ads');
  assert.equal(yeni.type, eski.type);
  assert.deepEqual(platformaGiden(yeni, 'android'), platformaGiden(eski, 'android'));
});

test('ürün kimliği: Android remove_ads kalır, iOS App Store Connect’teki kimlik', async () => {
  const { reklamKaldirUrunId } = await yukle();
  assert.equal(reklamKaldirUrunId('android'), 'remove_ads');
  assert.equal(reklamKaldirUrunId('ios'), 'com.bilal.takipcianaliz.remove_ads');
});

test('istek: iOS apple.sku taşır', async () => {
  const { satinAlmaIstegi } = await yukle();
  const istek = satinAlmaIstegi('remove_ads');
  assert.deepEqual(platformaGiden(istek, 'ios'), { sku: 'remove_ads' });
  assert.deepEqual(istek, {
    request: { apple: { sku: 'remove_ads' }, google: { skus: ['remove_ads'] } },
    type: 'in-app',
  });
});

test('iptal iki platformda sessiz', async () => {
  const { hataSonucu } = await yukle();
  assert.equal(hataSonucu('user-cancelled', 'android'), 'iptal');
  assert.equal(hataSonucu('user-cancelled', 'ios'), 'iptal');
});

test('iOS Ask to Buy / ertelenen ödeme hata değil, onay bekler', async () => {
  const { hataSonucu } = await yukle();
  assert.equal(hataSonucu('deferred-payment', 'ios'), 'bekliyor');
  assert.equal(hataSonucu('pending', 'ios'), 'bekliyor');
  assert.equal(hataSonucu('network-error', 'ios'), 'hata');
  assert.equal(hataSonucu(undefined, 'ios'), 'hata');
});

test('Android hata eşlemesi bugünkü gibi (yalnız iptal sessiz, gerisi hata)', async () => {
  const { hataSonucu } = await yukle();
  const eski = (kod) => (kod === 'user-cancelled' ? 'iptal' : 'hata');
  for (const kod of ['user-cancelled', 'deferred-payment', 'pending', 'network-error', 'unknown', undefined, null]) {
    assert.equal(hataSonucu(kod, 'android'), eski(kod), String(kod));
  }
});

test('güncelleme: purchased ürün verir; iOS pending onay bekler, Android pending hazıra döner', async () => {
  const { guncellemeSonucu } = await yukle();
  assert.equal(guncellemeSonucu('purchased', 'android'), 'verildi');
  assert.equal(guncellemeSonucu('purchased', 'ios'), 'verildi');
  assert.equal(guncellemeSonucu('pending', 'ios'), 'bekliyor');
  assert.equal(guncellemeSonucu('pending', 'android'), 'yok');
  assert.equal(guncellemeSonucu('unknown', 'ios'), 'yok');
});

test('geri yükleme: Android eşitleme çağırmaz', async () => {
  const { esitlemeyiDene } = await yukle();
  let cagri = 0;
  assert.equal(await esitlemeyiDene('android', async () => void cagri++), 'atlandi');
  assert.equal(cagri, 0);
});

test('geri yükleme: iOS App Store eşitlemesini çağırır', async () => {
  const { esitlemeyiDene } = await yukle();
  let cagri = 0;
  assert.equal(await esitlemeyiDene('ios', async () => void cagri++), 'esitlendi');
  assert.equal(cagri, 1);
});

test('geri yükleme: Apple Hesabı girişinin iptali sessiz, diğer hata loglanır; hiç hata atmaz', async () => {
  const { esitlemeyiDene } = await yukle();
  const loglar = [];
  const iptal = Object.assign(new Error('iptal'), { code: 'user-cancelled' });
  assert.equal(await esitlemeyiDene('ios', async () => { throw iptal; }, (h) => loglar.push(h)), 'iptal');
  assert.equal(loglar.length, 0);
  const ag = Object.assign(new Error('ag'), { code: 'sync-error' });
  assert.equal(await esitlemeyiDene('ios', async () => { throw ag; }, (h) => loglar.push(h)), 'esitlenemedi');
  assert.deepEqual(loglar, [ag]);
  assert.equal(await esitlemeyiDene('ios', async () => { throw null; }, (h) => loglar.push(h)), 'esitlenemedi');
});
