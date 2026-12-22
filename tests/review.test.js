// Mağaza adresi: Android Play adresleri eskisiyle aynı, iOS App Store yorum sayfası, Apple ID yoksa null.
const test = require('node:test');
const assert = require('node:assert/strict');

const yukle = () => import('../src/lib/magazaAdresi.ts');

test('Android adresleri bugünküyle aynı', async () => {
  const { magazaAdresi } = await yukle();
  const beklenen = {
    birincil: 'market://details?id=com.bilal.takipcianaliz',
    yedek: 'https://play.google.com/store/apps/details?id=com.bilal.takipcianaliz',
  };
  assert.deepEqual(magazaAdresi('android'), beklenen);
  // Apple ID verilse de Android etkilenmez
  assert.deepEqual(magazaAdresi('android', '1234567890'), beklenen);
});

test('iOS adresi Apple ID ile yorum yazma sayfası', async () => {
  const { magazaAdresi } = await yukle();
  assert.deepEqual(magazaAdresi('ios', '1234567890'), {
    birincil: 'itms-apps://apps.apple.com/app/id1234567890?action=write-review',
    yedek: 'https://apps.apple.com/app/id1234567890?action=write-review',
  });
  assert.equal(magazaAdresi('ios', ' 42 ').yedek, 'https://apps.apple.com/app/id42?action=write-review');
});

test('iOS’ta Apple ID yoksa ya da geçersizse null (Play’e düşmez)', async () => {
  const { magazaAdresi } = await yukle();
  for (const id of [undefined, '', '  ', 'id123', '12a', 'com.bilal.takipcianaliz']) {
    assert.equal(magazaAdresi('ios', id), null, String(id));
  }
});
