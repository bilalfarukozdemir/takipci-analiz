#!/usr/bin/env bash
# App Store görselleri: ios-ekran.sh <simülatör .app> <çıktı klasörü> [dil...]
# Her dilde temiz kurulum, örnek veri, dört ekran. Hata veren dil atlanır; sonunda çıkış kodu 1 olur.
set -uo pipefail
uygulama=$1; cikti=$(mkdir -p "$2" && cd "$2" && pwd); shift 2
diller=("$@"); [ ${#diller[@]} -gt 0 ] || diller=(en tr es pt fr de it id vi hi ar ja ko)
paket=$(node -p "require('./app.json').expo.ios.bundleIdentifier")

cihaz=$(xcrun simctl list devices available -j | python3 -c "
import json, sys
d = json.load(sys.stdin)['devices']
print(next(x['udid'] for r in sorted(d, reverse=True) if 'iOS' in r for x in d[r] if x['name'].endswith('Pro Max')))")
xcrun simctl boot "$cihaz"; xcrun simctl bootstatus "$cihaz" -b
xcrun simctl ui "$cihaz" appearance dark
xcrun simctl status_bar "$cihaz" override --time 9:41 --batteryState charged --batteryLevel 100 \
  --dataNetwork wifi --wifiBars 3 --cellularMode active --cellularBars 4

kalan=0
for dil in "${diller[@]}"; do
  mkdir -p "$cikti/$dil"
  xcrun simctl uninstall "$cihaz" "$paket" 2>/dev/null
  xcrun simctl install "$cihaz" "$uygulama"
  python3 scripts/ios_ekran_akis.py "$paket" "$dil" > "$cikti/$dil/akis.yaml"
  xcrun simctl launch "$cihaz" "$paket" -AppleLanguages "($dil)"
  sleep 8
  isaret=$(mktemp)
  (cd "$cikti/$dil" && maestro --device "$cihaz" test akis.yaml); sonuc=$?
  # Maestro sürümüne göre kareler çalışma klasörüne ya da ~/.maestro altına yazılıyor
  find "$HOME/.maestro" -name '[1-4]-*.png' -newer "$isaret" -exec cp {} "$cikti/$dil/" \;
  adet=$(find "$cikti/$dil" -name '[1-4]-*.png' | wc -l | tr -d ' ')
  if [ $sonuc -eq 0 ] && [ "$adet" -eq 4 ]; then echo "TAMAM $dil"
  else echo "::error::$dil çekilemedi (kare: $adet)"; find "$HOME/.maestro/tests" | tail -20; xcrun simctl io "$cihaz" screenshot "$cikti/$dil/hata.png"; kalan=1; fi
done
exit $kalan
