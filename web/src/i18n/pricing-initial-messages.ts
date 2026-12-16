import type { interfaceLocales } from "@/lib/interface-locale-ids";

type Columns<T extends readonly string[] = typeof interfaceLocales> = { readonly [I in keyof T]: string };
export const pricingInitialMessages = {
    billingPeriod: ["付费周期", "付款週期", "付款週期", "Billing period", "支払い期間", "결제 주기", "Ciclo de pago", "Ciclo de pagamento", "Période de facturation", "Abrechnungszeitraum"],
    team: ["团队会员", "團隊會員", "團隊會員", "Team", "チームプラン", "팀 요금제", "Equipo", "Equipe", "Équipe", "Team"],
    month: ["月付", "月付", "月繳", "Monthly", "月払い", "월간", "Mensual", "Mensal", "Mensuel", "Monatlich"],
    quarter: ["季付", "季付", "季繳", "Quarterly", "3か月払い", "분기", "Trimestral", "Trimestral", "Trimestriel", "Vierteljährlich"],
    year: ["年付", "年付", "年繳", "Yearly", "年払い", "연간", "Anual", "Anual", "Annuel", "Jährlich"],
    pricingTitle: [
        "AI 影视创作价格与积分方案",
        "AI 影視創作價格與積分方案",
        "AI 影視創作方案與點數",
        "AI film plans and credits",
        "AI 映像制作プラン・クレジット",
        "AI 영상 제작 요금 및 크레딧",
        "Planes y créditos de creación audiovisual",
        "Planos e créditos de criação audiovisual",
        "Forfaits et crédits de création vidéo",
        "Tarife und Guthaben für KI-Filmproduktionen",
    ],
    creatorMembership: ["创作会员", "創作會員", "創作會員", "Creator membership", "クリエイターメンバーシップ", "크리에이터 멤버십", "Membresía de creador", "Plano de criador", "Abonnement créateur", "Kreativmitgliedschaft"],
    yearUnit: ["年", "年", "年", "yr", "年", "년", "año", "ano", "an", "Jahr"],
    quarterUnit: ["季", "季", "季", "quarter", "3か月", "분기", "trimestre", "trimestre", "trimestre", "Quartal"],
    monthUnit: ["月", "月", "月", "mo", "月", "월", "mes", "mês", "mois", "Monat"],
    monthlyEquivalent: ["折合每月 {{amount}}", "折合每月 {{amount}}", "平均每月 {{amount}}", "{{amount}} per month", "月額換算 {{amount}}", "월 환산 {{amount}}", "{{amount}} al mes", "{{amount}} por mês", "{{amount}} par mois", "{{amount}} pro Monat"],
    savePercent: ["省 {{percent}}%", "省 {{percent}}%", "省 {{percent}}%", "Save {{percent}}%", "{{percent}}% お得", "{{percent}}% 절약", "Ahorra {{percent}}%", "Economize {{percent}}%", "Économisez {{percent}} %", "{{percent}} % sparen"],
    seatUnit: ["席", "席", "席", "seat", "席", "좌석", "plaza", "vaga", "place", "Platz"],
    planCreditUnit: ["积分 / {{unit}}", "積分 / {{unit}}", "點 / {{unit}}", "credits / {{unit}}", "クレジット / {{unit}}", "크레딧 / {{unit}}", "créditos / {{unit}}", "créditos / {{unit}}", "crédits / {{unit}}", "Punkte / {{unit}}"],
} satisfies Record<string, Columns>;
