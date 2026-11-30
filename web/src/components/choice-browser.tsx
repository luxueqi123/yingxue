import { useInterfaceTranslation } from "@/stores/use-interface-locale-store";
import type { InterfaceMessageKey } from "@/lib/interface-locale";
import { Input } from "antd";
import { Search } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import "./choice-browser.css";

export type BrowserChoice = {
    value: string;
    label: string;
    badge?: ReactNode;
    subtitle?: string;
    vendor?: string;
    searchText?: string;
    disabled?: boolean;
    details: Array<{ label: string; value: ReactNode }>;
};

/** A controlled form field: searching never changes the selected value. */
export function ChoiceBrowser({
    value,
    onChange,
    options,
    label,
    placeholder,
    loading = false,
    error = "",
    disabled = false,
    id,
    ...aria
}: {
    value?: string;
    onChange?: (value: string) => void;
    options: BrowserChoice[];
    label: string;
    placeholder?: string;
    loading?: boolean;
    error?: string;
    disabled?: boolean;
    id?: string;
    "aria-describedby"?: string;
    "aria-invalid"?: boolean | "true" | "false";
}) {
    const { t } = useInterfaceTranslation();
    const searchPlaceholder = placeholder ?? t("choiceBrowserUi.searchPlaceholder" as InterfaceMessageKey);
    const name = useId();
    const [query, setQuery] = useState("");
    const selected = options.find((option) => option.value === value);
    const normalizedQuery = query.trim().toLowerCase();
    const visible = options.filter((option) => [option.label, option.subtitle, option.vendor, option.searchText].join(" ").toLowerCase().includes(normalizedQuery));
    const unavailable = disabled || loading || Boolean(error);

    return (
        <div className="choice-browser">
            <Input id={id} {...aria} allowClear aria-label={t("choiceBrowserUi.searchLabel" as InterfaceMessageKey, { label })} disabled={unavailable} prefix={<Search className="size-3.5" aria-hidden="true" />} placeholder={searchPlaceholder} value={query} onChange={(event) => setQuery(event.target.value)} />
            {loading || error || !options.length ? (
                <div className="choice-browser-state" role={error ? "alert" : "status"}>
                    {loading ? t("choiceBrowserUi.loadingChoices" as InterfaceMessageKey) : error || t("choiceBrowserUi.noChoices" as InterfaceMessageKey)}
                </div>
            ) : (
                <div className="choice-browser-panels">
                    <div className="choice-browser-list" role="radiogroup" aria-label={label}>
                        {visible.map((option) => (
                            <label key={option.value} className="choice-browser-option" data-selected={option.value === value}>
                                <span className="choice-browser-main">
                                    <strong>
                                        {option.label} {option.badge}
                                    </strong>
                                    <span title={option.subtitle}>{option.subtitle}</span>
                                </span>
                                <span className="choice-browser-vendor" title={option.vendor}>
                                    {option.vendor}
                                </span>
                                <input type="radio" name={name} value={option.value} checked={option.value === value} disabled={unavailable || option.disabled} onChange={() => onChange?.(option.value)} />
                            </label>
                        ))}
                        {!visible.length && (
                            <div className="choice-browser-state" role="status">
                                {t("sharedDialogsUi.noMatchingOptions")}
                            </div>
                        )}
                    </div>
                    <div className="choice-browser-detail" aria-live="polite">
                        <span>{t("sharedDialogsUi.currentSelection")}</span>
                        {selected ? (
                            <>
                                <strong>{selected.label}</strong>
                                <dl>
                                    {selected.details.map((detail) => (
                                        <div key={detail.label}>
                                            <dt>{detail.label}</dt>
                                            <dd>{detail.value}</dd>
                                        </div>
                                    ))}
                                </dl>
                            </>
                        ) : (
                            <p>{value ? t("choiceBrowserUi.unavailableValue" as InterfaceMessageKey, { value }) : t("choiceBrowserUi.selectToViewDetails" as InterfaceMessageKey)}</p>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
