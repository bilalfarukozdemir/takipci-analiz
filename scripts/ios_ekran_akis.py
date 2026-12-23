"""Bir dilin Maestro akışını yazar: ios_ekran_akis.py <paket> <dil>. Düğmeler o dilin metinleriyle bulunur."""
import json
import re
import sys
from pathlib import Path

paket, dil = sys.argv[1:]
m = json.loads((Path(__file__).parent.parent / f'src/i18n/{dil}.json').read_text())


def iceren(metin):
    return '(?s).*' + re.escape(metin) + '.*'


ornek, ayarlar, ana = m['sample']['button'], m['tabs']['settings'], m['tabs']['home']
liste = m['categories']['notFollowingBack']['desc']
kaydir = {'swipe': {'start': '50%, 75%', 'end': '50%, 32%', 'duration': 900}}
bekle = {'waitForAnimationToEnd': {'timeout': 4000}}
dil_satiri = iceren(m['history']['language']['system'] + ' · ')


def sekme(ad):
    # etiket "⚙️ Ayarlar" gibi okunur; metnin sonunda tam ad aranır
    return {'tapOn': '(?s)(.*\\W)?' + re.escape(ad)}


def gorunene_kadar(dokun, hedef):
    # açılışta ilk dokunuş bazen yutuluyor: hedef görünmedikçe yeniden dokun, sonunda şart koş
    return [{'repeat': {'times': 5, 'while': {'notVisible': hedef}, 'commands': [dokun, bekle]}},
            {'assertVisible': hedef}]


adimlar = [
    {'extendedWaitUntil': {'visible': iceren(ornek), 'timeout': 60000}}, bekle,
    *gorunene_kadar({'tapOn': iceren(ornek)}, iceren(m['home']['lastAnalysis'])), {'takeScreenshot': '1-home'},
    kaydir, bekle, {'takeScreenshot': '2-highlights'},
    *gorunene_kadar(sekme(ayarlar), dil_satiri),
    {'tapOn': dil_satiri}, bekle, {'takeScreenshot': '4-languages'},
    {'tapOn': {'point': '50%, 6%'}}, bekle,
    *gorunene_kadar(sekme(ana), iceren(m['home']['lastAnalysis'])), kaydir, bekle,
    {'tapOn': iceren(liste)}, bekle, {'assertVisible': iceren(m['categories']['notFollowingBack']['title'])},
    {'takeScreenshot': '3-list'},
]
print(json.dumps({'appId': paket}))
print('---')
print(json.dumps(adimlar, ensure_ascii=False))
