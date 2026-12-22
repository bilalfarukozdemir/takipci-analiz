// App Store metinleri: App Store Connect sınırları (ad 30, alt başlık 30, anahtar kelime 100, açıklama 4000).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'store', 'appstore');
const SINIR = { name: 30, subtitle: 30, keywords: 100, description: 4000 };

test('App Store metinleri sınırları aşmaz, başka platformu ve markayı anmaz', () => {
  const dosyalar = fs.readdirSync(DIR).filter((f) => f.endsWith('.json'));
  // uygulamanın 14 dilinden Farsça App Store'da yok; İspanyolca iki bölge
  assert.equal(dosyalar.length, 14);
  for (const f of dosyalar) {
    const d = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
    for (const [alan, sinir] of Object.entries(SINIR)) {
      assert.equal(typeof d[alan], 'string', `${f}: ${alan}`);
      assert.ok(d[alan].trim(), `${f}: ${alan} boş`);
      assert.ok([...d[alan]].length <= sinir, `${f}: ${alan} ${[...d[alan]].length}/${sinir}`);
      assert.ok(!/android|google play|play store/i.test(d[alan]), `${f}: ${alan} başka platformu anıyor`);
    }
    for (const alan of ['name', 'subtitle', 'keywords']) {
      assert.ok(!/insta|\big\b|\bmeta\b/i.test(d[alan]), `${f}: ${alan} marka içeriyor`);
    }
    assert.ok(!/,\s|,,|^,|,$/.test(d.keywords), `${f}: anahtar kelime ayracı`);
  }
});
