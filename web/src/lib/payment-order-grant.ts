import { formatCredits } from "@/constant/credits";
import { formatStorageCapacity, formatStorageDuration } from "@/lib/account-storage-usage";
import type { PaymentOrder } from "@/services/api/payments";
import { translate } from "@/i18n";

/** 订单发放的权益描述：积分数量或扩容容量与有效期。 */
export function paymentOrderGrantLabel(order: Pick<PaymentOrder, "productKind" | "creditsMicrocredits" | "storageBytes" | "storageDurationDays" | "creditsAtPurchase" | "seatCount" | "membershipMonths">) {
    const points = formatCredits(order.creditsMicrocredits, 6);
    if (order.productKind === "studio_pass") return `创作主场 · ${order.membershipMonths} 个月`;
    if (order.productKind === "team_seats") return `${order.seatCount} 席 · ${order.membershipMonths} 个月 · 团队积分 ${points}`;
    if (order.productKind === "template_video") return "生成 1 条视频";
    if (order.productKind === "membership") return order.creditsAtPurchase ? `${order.membershipMonths} 个月 · ${points} 积分一次到账` : `每月 ${points} 积分`;
    if (order.productKind === "storage") return `${formatStorageCapacity(order.storageBytes || 0)} 存储空间 · ${formatStorageDuration(order.storageDurationDays || 0)}`;
    return `${formatCredits(order.creditsMicrocredits, 6)} 积分`;
}

export function creatorGrantStatus(order: PaymentOrder, closed = false) {
    switch (order.productKind) {
        case "studio_pass":
            return closed ? "订单已关闭，未开通创作主场" : "创作主场已开通或续期";
        case "team_seats":
            return closed ? "订单已关闭，未发放席位" : "团队席位已发放，积分已入团队资金池";
        case "membership":
            return closed ? "订单已关闭，未开通会员" : "会员已开通或续期";
        case "template_video":
            return closed ? "订单已关闭，未提交生成" : order.templateCreditReturned ? "生成条件已变更，本单金额已全额转入积分钱包" : "已支付，视频任务已提交";
    }
}

export function purchaseReturnPath(order: PaymentOrder) {
    const id = encodeURIComponent(order.id);
    if (order.productKind === "studio_pass") return `/membership?audience=home&paymentOrder=${id}`;
    if (order.productKind === "membership") return `/membership?paymentOrder=${id}`;
    if (order.productKind === "team_seats" && order.teamId) return `/membership?audience=team&teamId=${encodeURIComponent(order.teamId)}&paymentOrder=${id}`;
    if (order.productKind === "template_video") return `/toolbox/video?tool=${encodeURIComponent(order.productId)}&paymentOrder=${id}`;
}
