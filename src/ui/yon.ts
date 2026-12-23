import { I18nManager } from 'react-native';

// Yönü yalnız I18nManager belirler; iki yandaki LRM, metin motorunun oku ayrıca aynalamasını önler.
// Yön değişince uygulama yeniden yüklendiği için sabit yeterli.
const SOL = '\u200E‹\u200E';
const SAG = '\u200E›\u200E';

export const GERI_OK = I18nManager.isRTL ? SAG : SOL;
export const ILERI_OK = I18nManager.isRTL ? SOL : SAG;
