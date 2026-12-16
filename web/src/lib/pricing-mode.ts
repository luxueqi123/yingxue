export function pricingMode(params: URLSearchParams) {
    const shopMode = params.get("purchase") === "credits";
    const homeMode = !shopMode && params.get("audience") === "home";
    const teamMode = !shopMode && !homeMode && (params.get("audience") === "team" || Boolean(params.get("teamId")));
    return { shopMode, homeMode, teamMode };
}
