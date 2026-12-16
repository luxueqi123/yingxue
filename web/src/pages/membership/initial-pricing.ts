import { pricingInitialMessages as labels } from "@/i18n/pricing-initial-messages";
import { INTERFACE_LOCALE_KEY, interfaceLocales } from "@/lib/interface-locale-ids";
import { pagePlansElement, parsePagePlans } from "./page-plans";
import { discountPercent, displayPrice, offer, periodCredits, periods, pricingSelection, visiblePlans } from "./pricing-offers";

function localeIndex() {
    try {
        const saved = JSON.parse(localStorage.getItem(INTERFACE_LOCALE_KEY) || "null");
        return Math.max(0, interfaceLocales.indexOf(saved?.state?.locale));
    } catch {
        return 0;
    }
}

function append<Tag extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: Tag, className: string, text?: string) {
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
    const hints = document.querySelector<HTMLTemplateElement>("template#pricing-preloads");
    if (hints) document.head.append(hints.content);
    const notice = document.getElementById("boot-recovery");
    const script = pagePlansElement();
    const catalog = script && parsePagePlans(script);
    if (!notice || !catalog) return;
    const { plans, usdCnyRate } = catalog;
    const selection = pricingSelection(new URLSearchParams(location.search), usdCnyRate);
    const { shopMode, homeMode } = selection;
    if (homeMode || shopMode) return;
    if (!visiblePlans(plans, selection).length) return;

    const index = localeIndex();
    const t = (key: keyof typeof labels) => labels[key][index];
    const page = document.createElement("div");
    page.className = "app-user-workspace";
    append(page, "style", "", styles);
    const layout = append(append(page, "main", "app-user-content pricing-page"), "div", "pricing-layout");
    const banner = append(append(layout, "header", "pricing-banner"), "div", "");
    append(banner, "h1", "", t("pricingTitle"));
    const audiences = append(layout, "nav", "pricing-audiences");
    audiences.setAttribute("aria-label", t("pricingTitle"));
    const switches = append(append(layout, "div", "pricing-switches"), "div", "pricing-periods");
    switches.setAttribute("role", "group");
    switches.setAttribute("aria-label", t("billingPeriod"));
    const grid = append(layout, "div", "pricing-grid pricing-plans");
    const quote = Object.assign(notice, { pricingURL: location.href });
    const audienceButtons = (["personal", "team"] as const).map((view) => {
        const button = append(audiences, "button", "", t(view === "team" ? "team" : "creatorMembership"));
        button.type = "button";
        button.onclick = () => {
            if (button.getAttribute("aria-pressed") !== "true") change("audience", view);
        };
        return { button, view };
    });
    const periodButtons = periods.map(({ months }) => {
        const button = append(switches, "button", "");
        button.type = "button";
        button.onclick = () => {
            if (button.getAttribute("aria-pressed") !== "true") change("months", String(months));
        };
        return { button, months };
    });

    function change(key: "audience" | "months", value: string) {
        if (!quote.isConnected || quote.pricingURL !== location.href) return;
        const url = new URL(location.href);
        url.searchParams.set(key, value);
        url.searchParams.delete("purchase");
        if (key === "audience") url.searchParams.delete("teamId");
        history.replaceState(history.state, "", url.href);
        quote.pricingURL = location.href;
        render(pricingSelection(url.searchParams, usdCnyRate));
        // replaceState alone won't notify a browser router already waiting on its lazy route.
        dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
    }

    function render(current: typeof selection) {
        const active = visiblePlans(plans, current);
        for (const { button, view } of audienceButtons) {
            button.setAttribute("aria-pressed", String(current.teamMode === (view === "team")));
            button.disabled = !visiblePlans(plans, { ...current, teamMode: view === "team" }).length;
        }
        for (const { button, months } of periodButtons) {
            button.setAttribute("aria-pressed", String(current.months === months));
            button.disabled = !visiblePlans(plans, { ...current, months }).length;
            button.textContent = t(months === 12 ? "year" : months === 3 ? "quarter" : "month");
            const savings = Math.max(0, ...active.map((plan) => discountPercent(plan, months)));
            if (savings) button.prepend(Object.assign(document.createElement("small"), { textContent: t("savePercent").replace("{{percent}}", String(savings)) }));
        }
        grid.replaceChildren();
        renderPlans(grid, active, current, usdCnyRate, index);
    }

    render(selection);
    notice.dataset.prices = "";
    notice.removeAttribute("aria-live");
    notice.removeAttribute("role");
    notice.querySelector("p")?.setAttribute("role", "status");
    notice.prepend(page);
}

function renderPlans(grid: HTMLElement, plans: ReturnType<typeof visiblePlans>, { teamMode, months, displayCurrency }: ReturnType<typeof pricingSelection>, rate: string | undefined, index: number) {
    const t = (key: keyof typeof labels) => labels[key][index];
    const unit = t(months === 12 ? "yearUnit" : months === 3 ? "quarterUnit" : "monthUnit");
    const seat = teamMode ? " / " + t("seatUnit") : "";
    for (const plan of plans) {
        const money = (value: number) => displayPrice(value, plan.currency ?? "CNY", displayCurrency, rate);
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
}
