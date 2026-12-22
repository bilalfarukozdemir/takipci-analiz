// Reklam birimi seçimi: Android eski davranış, iOS ayrı değişkenler, ADS_TEST ve test yayıncı koruması.
const test = require('node:test');
const assert = require('node:assert/strict');

const yukle = () => import('../src/lib/reklamKimlik.ts');
const ANDROID_GERCEK = 'ca-app-pub-1111111111111111/2222222222';
const IOS_GERCEK = 'ca-app-pub-1111111111111111/3333333333';
const ANDROID_TEST = 'ca-app-pub-3940256099942544/6300978111';
const IOS_TEST = 'ca-app-pub-3940256099942544/2934735716';
const G = (o) => ({ gelistirme: false, android: ANDROID_GERCEK, ios: IOS_GERCEK, ...o });

test('Android eski değişkeni, iOS yeni değişkeni seçer', async () => {
  const { reklamBirimiSec } = await yukle();
  assert.equal(reklamBirimiSec(G({ platform: 'android', testId: ANDROID_TEST })), ANDROID_GERCEK);
  assert.equal(reklamBirimiSec(G({ platform: 'ios', testId: IOS_TEST })), IOS_GERCEK);
});

test('boş kimlik → kapalı (iki platformda)', async () => {
  const { reklamBirimiSec } = await yukle();
  for (const bos of [undefined, '']) {
    assert.equal(reklamBirimiSec(G({ platform: 'android', android: bos, testId: ANDROID_TEST })), null);
    assert.equal(reklamBirimiSec(G({ platform: 'ios', ios: bos, testId: IOS_TEST })), null);
  }
  assert.equal(reklamBirimiSec(G({ platform: 'ios', ios: '   ', testId: IOS_TEST })), null);
});

test('iOS Android birimine düşmez', async () => {
  const { reklamBirimiSec } = await yukle();
  assert.equal(reklamBirimiSec(G({ platform: 'ios', ios: undefined, testId: IOS_TEST })), null);
});

test('iOS release + test yayıncı kimliği → kapalı', async () => {
  const { reklamBirimiSec } = await yukle();
  assert.equal(reklamBirimiSec(G({ platform: 'ios', ios: IOS_TEST, testId: IOS_TEST })), null);
});

test('ADS_TEST=1 yalnız iOS’ta TestIds açar', async () => {
  const { reklamBirimiSec } = await yukle();
  assert.equal(reklamBirimiSec(G({ platform: 'ios', testBayragi: '1', testId: IOS_TEST })), IOS_TEST);
  assert.equal(reklamBirimiSec(G({ platform: 'ios', testBayragi: '1', ios: undefined, testId: IOS_TEST })), IOS_TEST);
  assert.equal(reklamBirimiSec(G({ platform: 'ios', testBayragi: '0', testId: IOS_TEST })), IOS_GERCEK);
  // Android bayrağı yok sayar
  assert.equal(reklamBirimiSec(G({ platform: 'android', testBayragi: '1', testId: ANDROID_TEST })), ANDROID_GERCEK);
  assert.equal(reklamBirimiSec(G({ platform: 'android', testBayragi: '1', android: undefined, testId: ANDROID_TEST })), null);
});

test('geliştirmede iki platform da TestIds kullanır', async () => {
  const { reklamBirimiSec } = await yukle();
  assert.equal(reklamBirimiSec(G({ platform: 'android', gelistirme: true, testId: ANDROID_TEST })), ANDROID_TEST);
  assert.equal(reklamBirimiSec(G({ platform: 'ios', gelistirme: true, testId: IOS_TEST })), IOS_TEST);
});

test('Android eski formülle birebir aynı (__DEV__ ? TestIds : env, boşsa kapalı)', async () => {
  const { reklamBirimiSec } = await yukle();
  const eski = (dev, env, testId) => (dev ? testId : env) || null;
  for (const dev of [true, false]) {
    for (const env of [undefined, '', ANDROID_GERCEK, ANDROID_TEST]) {
      for (const bayrak of [undefined, '1']) {
        const g = { platform: 'android', gelistirme: dev, testBayragi: bayrak, android: env, ios: IOS_GERCEK, testId: ANDROID_TEST };
        assert.equal(reklamBirimiSec(g), eski(dev, env, ANDROID_TEST), JSON.stringify(g));
      }
    }
  }
});

test('diğer platformlarda kapalı', async () => {
  const { reklamBirimiSec } = await yukle();
  assert.equal(reklamBirimiSec(G({ platform: 'web', gelistirme: true, testId: '' })), null);
});
