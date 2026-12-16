import { pricingInitialMessages as labels } from "@/i18n/pricing-initial-messages";
import { INTERFACE_LOCALE_KEY, interfaceLocales } from "@/lib/interface-locale-ids";
import { pagePlansElement, parsePagePlans } from "./page-plans";
import { discountPercent, displayPrice, offer, periodCredits, pricingSelection, visiblePlans } from "./pricing-offers";

function localeIndex() {
    try {
        const saved = JSON.parse(localStorage.getItem(INTERFACE_LOCALE_KEY) || "null");
        return Math.max(0, interfaceLocales.indexOf(saved?.state?.locale));
    } catch {
        return 0;
    }
}

function append(parent: HTMLElement, tag: string, className: string, text?: string) {
    const child = document.createElement(tag);
    child.className = className;
    if (text !== undefined) child.textContent = text;
    parent.append(child);
    return child;
}

// This part of the real pricing page can render before React or the network client arrives.
// Only public per-period amounts are available here. Checkout stays in MembershipPage.
export function showInitialPricing(styles: string) {
    if (!/^\/pricing\/?$/.test(location.pathname)) return;
    const notice = document.getElementById("boot-recovery");
    const script = pagePlansElement();
    const catalog = script && parsePagePlans(script);
    if (!notice || !catalog) return;
    const selection = pricingSelection(new URLSearchParams(location.search), catalog.usdCnyRate);
    const { shopMode, homeMode, teamMode, months, displayCurrency } = selection;
    if (homeMode || shopMode) return;
    const plans = visiblePlans(catalog.plans, selection);
    if (!plans.length) return;

    const index = localeIndex();
    const t = (key: keyof typeof labels) => labels[key][index];
    const unit = t(months === 12 ? "yearUnit" : months === 3 ? "quarterUnit" : "monthUnit");
    const period = t(months === 12 ? "year" : months === 3 ? "quarter" : "month");
    const seat = teamMode ? " / " + t("seatUnit") : "";
    const page = document.createElement("div");
    page.className = "app-user-workspace";
    append(page, "style", "", styles);
    const layout = append(append(page, "main", "app-user-content pricing-page"), "div", "pricing-layout");
    const banner = append(append(layout, "header", "pricing-banner"), "div", "");
    append(banner, "h1", "", t("pricingTitle"));
    append(banner, "strong", "", t(teamMode ? "team" : "creatorMembership") + " · " + period);
    const grid = append(layout, "div", "pricing-grid pricing-plans");
    for (const plan of plans) {
        const money = (value: number) => displayPrice(value, plan.currency ?? "CNY", displayCurrency, catalog.usdCnyRate);
        const { price } = offer(plan, months);
        const card = append(grid, "article", "pricing-card pricing-plan-card");
        card.dataset.plan = plan.id;
        const body = append(card, "div", "pricing-plan-body");
        const name = append(body, "div", "pricing-card-name");
        append(name, "h2", "", plan.name);
        const savings = discountPercent(plan, months);
        if (savings) append(name, "span", "pricing-saving", t("savePercent").replace("{{percent}}", String(savings)));
        const line = append(body, "div", "pricing-price-row");
        append(line, "strong", "pricing-amount", money(price));
        append(line, "span", "", "/ " + unit + seat);
        if (months > 1) append(body, "p", "pricing-month-equivalent", t("monthlyEquivalent").replace("{{amount}}", money(Math.round(price / months))));
        const credits = append(append(body, "div", "pricing-plan-allowance"), "p", "pricing-period-credits");
        append(credits, "strong", "", periodCredits(plan, months, 1).toLocaleString(interfaceLocales[index]));
        append(credits, "span", "", t("planCreditUnit").replace("{{unit}}", unit) + seat);
    }
    notice.dataset.prices = "";
    notice.removeAttribute("aria-live");
    notice.removeAttribute("role");
    notice.querySelector("p")?.setAttribute("role", "status");
    notice.prepend(page);
}
