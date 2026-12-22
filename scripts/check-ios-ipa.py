#!/usr/bin/env python3
"""İmzalı IPA'yı yüklemeden önce denetler: check-ios-ipa.py <ipa>

Beklenen değerler depodan (app.json, languages.ts) ve iş akışının ortam
değişkenlerinden gelir. Kural tutmazsa listeyle birlikte 1 döner.
"""
import json
import os
import re
import sys
from pathlib import Path
from plistlib import loads
from zipfile import ZipFile

KOK = Path(__file__).resolve().parent.parent
TEST_YAYINCI = 'ca-app-pub-3940256099942544'


def denetle(ipa, env):
    expo = json.loads((KOK / 'app.json').read_text('utf8'))['expo']
    diller = re.findall(r"code: '([a-z]{2})'", (KOK / 'src/i18n/languages.ts').read_text('utf8'))
    magaza = env.get('IOS_DISTRIBUTION') == 'app_store'
    hatalar = []

    def kural(ad, tamam):
        if not tamam:
            hatalar.append(ad)

    with ZipFile(ipa) as z:
        adlar = set(z.namelist())
        plistler = [a for a in adlar if re.fullmatch(r'Payload/[^/]+\.app/Info\.plist', a)]
        if len(plistler) != 1:
            return ['Payload/*.app/Info.plist bulunamadı']
        kok = plistler[0][: -len('Info.plist')]
        info = loads(z.read(plistler[0]))
        kural('CFBundleIdentifier', info.get('CFBundleIdentifier') == expo['ios']['bundleIdentifier'])
        kural('CFBundleShortVersionString', info.get('CFBundleShortVersionString') == expo['version'])
        kural('CFBundleVersion', bool(env.get('IOS_BUILD_NUMBER')) and info.get('CFBundleVersion') == env['IOS_BUILD_NUMBER'])
        kural('yalnız iPhone (UIDeviceFamily)', info.get('UIDeviceFamily') == [1])
        kural('ITSAppUsesNonExemptEncryption', info.get('ITSAppUsesNonExemptEncryption') is False)
        kural('NSUserTrackingUsageDescription', bool(info.get('NSUserTrackingUsageDescription')))
        kural('SKAdNetworkItems', len(info.get('SKAdNetworkItems') or []) > 0)
        kural('PrivacyInfo.xcprivacy', f'{kok}PrivacyInfo.xcprivacy' in adlar)
        for d in diller:
            kural(f'{d}.lproj/InfoPlist.strings', f'{kok}{d}.lproj/InfoPlist.strings' in adlar)

        calisan = f"{kok}{info.get('CFBundleExecutable')}"
        kural('IgCookies yerel modülü', calisan in adlar and b'IgCookiesModule' in z.read(calisan))
        paket = f'{kok}main.jsbundle'
        kural('main.jsbundle', paket in adlar)

        gad = info.get('GADApplicationIdentifier') or ''
        kural('GADApplicationIdentifier', gad.startswith('ca-app-pub-'))
        if magaza:
            kural('gerçek AdMob uygulama kimliği', gad == env.get('ADMOB_IOS_APP_ID') and not gad.startswith(TEST_YAYINCI))
            js = z.read(paket) if paket in adlar else b''
            for ad in ('EXPO_PUBLIC_ADMOB_IOS_BANNER_ID', 'EXPO_PUBLIC_ADMOB_IOS_REWARDED_ID', 'EXPO_PUBLIC_APP_STORE_ID'):
                kural(f'pakette {ad}', bool(env.get(ad)) and env[ad].encode() in js)
    return hatalar


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sonuc = denetle(sys.argv[1], os.environ)
    if sonuc:
        sys.exit('IPA denetimi başarısız:\n- ' + '\n- '.join(sonuc))
    print('IPA denetimi geçti')
