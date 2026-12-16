export const INTERFACE_LOCALE_KEY = "yingxue:interface-locale:v1";
export const interfaceLocales = ["zh-CN", "zh-HK", "zh-TW", "en-US", "ja-JP", "ko-KR", "es-ES", "pt-BR", "fr-FR", "de-DE"] as const;
export type InterfaceLocale = typeof interfaceLocales[number];
