import { interfaceLocales, type InterfaceLocale } from "@/lib/interface-locale-ids";

const labels = {
    activity: ["活动奖励", "活動獎勵", "活動獎勵", "Referral rewards", "紹介特典", "추천 보상", "Premios por invitaciones", "Prêmios por indicação", "Récompenses de parrainage", "Empfehlungsprämien"],
    registration: ["邀请注册", "邀請註冊", "邀請註冊", "Invited signup", "招待登録", "초대 가입", "Registro por invitación", "Cadastro indicado", "Inscription parrainée", "Geworbene Registrierung"],
    welcome: ["受邀注册", "受邀註冊", "受邀註冊", "Welcome bonus", "登録特典", "가입 환영 보상", "Bono de bienvenida", "Bônus de boas-vindas", "Prime de bienvenue", "Willkommensprämie"],
    first_order: ["首单奖励", "首單獎勵", "首單獎勵", "First purchase", "初回購入", "첫 결제", "Primera compra", "Primeira compra", "Premier achat", "Erster Kauf"],
    tier: ["阶梯加奖", "階梯加獎", "階梯加獎", "Tier bonus", "段階別ボーナス", "단계별 추가 보상", "Bono por nivel", "Bônus por nível", "Prime de palier", "Stufenbonus"],
    locked: ["冻结中", "凍結中", "凍結中", "On hold", "保留中", "보류 중", "En espera", "Em espera", "En attente", "Vorgemerkt"],
    granted: ["已到账", "已到帳", "已入帳", "Credited", "付与済み", "지급됨", "Abonado", "Creditado", "Crédité", "Gutgeschrieben"],
    recovering: ["撤销待收回", "撤銷待收回", "撤銷待收回", "Recovery pending", "回収中", "회수 중", "Recuperación pendiente", "Recuperação pendente", "Récupération en cours", "Rückforderung läuft"],
    revoked: ["已撤销", "已撤銷", "已撤銷", "Revoked", "取消済み", "취소됨", "Anulado", "Revogado", "Annulé", "Widerrufen"],
    hold: ["冻结天数", "凍結天數", "凍結天數", "Hold (days)", "保留日数", "보류 일수", "Días de espera", "Dias de espera", "Délai (jours)", "Sperrfrist (Tage)"],
    cap: ["首单上限", "首單上限", "首單上限", "First purchase cap", "初回特典上限", "첫 결제 상한", "Tope de primera compra", "Limite da primeira compra", "Plafond du premier achat", "Obergrenze beim Erstkauf"],
    paid: ["付费人数", "付費人數", "付費人數", "Paying referrals", "購入済みの招待者数", "결제한 초대 인원", "Invitados con compra", "Convidados pagantes", "Filleuls ayant payé", "Zahlende Geworbene"],
    recovered: ["已收回", "已收回", "已收回", "Recovered", "回収済み", "회수됨", "Recuperado", "Recuperado", "Récupéré", "Zurückgebucht"],
} satisfies Record<string, readonly string[]>;

export function referralRewardLabel(locale: InterfaceLocale, key: keyof typeof labels) {
    return labels[key][interfaceLocales.indexOf(locale)];
}
