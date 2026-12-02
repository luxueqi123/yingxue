import { useTranslation } from "react-i18next";
import { useEffect, useSyncExternalStore } from "react";
import { currentLocale, translate } from "@/i18n";
import chinese from "./messages/zh-CN.json";
import english from "./messages/en-US.json";

export type MessageKey = string;
export type MessageValues = Record<string, string | number>;
type Catalog = Record<string, string>;
const catalogs = new Map<string, Catalog>([
    ["zh-CN", chinese],
    ["en-US", english],
]);
const loaders: Partial<Record<string, () => Promise<{ default: Catalog }>>> = {
    "zh-HK": () => import("./messages/zh-HK.json"),
    "zh-TW": () => import("./messages/zh-TW.json"),
    "ja-JP": () => import("./messages/ja-JP.json"),
    "ko-KR": () => import("./messages/ko-KR.json"),
    "es-ES": () => import("./messages/es-ES.json"),
    "pt-BR": () => import("./messages/pt-BR.json"),
};
const listeners = new Set<() => void>();
const loading = new Map<string, Promise<void>>();
let revision = 0;

export function currentLocaleText(key: string, values?: MessageValues) {
    const locale = currentLocale();
    const native = catalogs.get(locale)?.[key];
    const value = native ?? (locale.startsWith("zh") ? (chinese as Catalog)[key] : (english as Catalog)[key]);
    return value === undefined ? translate(key, values) : value.replace(/\{(\w+)\}/g, (literal, name) => String(values?.[name] ?? literal));
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
export function useI18n() {
    useTranslation();
    const locale = currentLocale();
    useSyncExternalStore(
        subscribe,
        () => revision,
        () => revision,
    );
    useEffect(() => {
        const load = loaders[locale];
        if (!load || catalogs.has(locale) || loading.has(locale)) return;
        const promise = load()
            .then((module) => {
                catalogs.set(locale, module.default);
                revision++;
                listeners.forEach((listener) => listener());
            })
            .finally(() => loading.delete(locale));
        loading.set(locale, promise);
    }, [locale]);
    return { locale, t: currentLocaleText, number: (value: number, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat(locale, options).format(value) };
}
