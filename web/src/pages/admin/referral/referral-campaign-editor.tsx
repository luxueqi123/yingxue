import { Button, InputNumber, Switch } from "antd";
import type { ReferralRewardPolicy } from "@/services/api/referral";

const emptyPolicy: ReferralRewardPolicy = { registrationCredits: 0, welcomeCredits: 0, firstOrderRateBasisPoints: 0, firstOrderCapCredits: 0, holdDays: 0, tiers: [] };

export function ReferralCampaignEditor({ value, onChange }: { value?: ReferralRewardPolicy | null; onChange: (v: ReferralRewardPolicy | null) => void }) {
    const fields = [
        ["registrationCredits", "邀请人每次注册奖励", 1_000_000],
        ["welcomeCredits", "被邀请人注册奖励", 1_000_000],
        ["firstOrderCapCredits", "首单奖励上限（积分）", 1_000_000],
        ["holdDays", "额外奖励冻结天数", 365],
    ] as const;
    return (
        <div className="grid gap-3 border-t border-border pt-3">
            <label className="flex items-center justify-between">
                <strong>额外推广奖励</strong>
                <Switch checked={Boolean(value)} aria-label="额外推广奖励" onChange={(enabled) => onChange(enabled ? { ...emptyPolicy } : null)} />
            </label>
            {value && (
                <>
                    {fields.map(([key, label, max]) => (
                        <label className="flex items-center justify-between gap-2" key={key}>
                            {label}
                            <InputNumber aria-label={label} min={0} max={max} precision={0} value={value[key]} onChange={(n) => onChange({ ...value, [key]: n ?? 0 })} />
                        </label>
                    ))}
                    <label className="flex items-center justify-between gap-2">
                        被邀请人首单奖励比例
                        <InputNumber aria-label="首单奖励比例" min={0} max={50} precision={2} suffix="%" value={value.firstOrderRateBasisPoints / 100} onChange={(n) => onChange({ ...value, firstOrderRateBasisPoints: Math.round((n ?? 0) * 100) })} />
                    </label>
                    <div className="grid gap-2">
                        <strong>付费人数与总返佣比例</strong>
                        {(value.tiers ?? []).map((tier, i, tiers) => (
                            <div className="flex items-center gap-2" key={i}>
                                <InputNumber
                                    aria-label={`第 ${i + 1} 阶付费人数`}
                                    suffix="人"
                                    min={1}
                                    max={1_000_000}
                                    precision={0}
                                    value={tier.paidFriends}
                                    onChange={(n) => onChange({ ...value, tiers: tiers.map((v, j) => (i === j ? { ...v, paidFriends: n ?? 0 } : v)) })}
                                />
                                <InputNumber
                                    aria-label={`第 ${i + 1} 阶总返佣比例`}
                                    suffix="%"
                                    min={0}
                                    max={50}
                                    precision={2}
                                    value={tier.rateBasisPoints / 100}
                                    onChange={(n) => onChange({ ...value, tiers: tiers.map((v, j) => (i === j ? { ...v, rateBasisPoints: Math.round((n ?? 0) * 100) } : v)) })}
                                />
                                <Button onClick={() => onChange({ ...value, tiers: tiers.filter((_, j) => i !== j) })}>删除</Button>
                            </div>
                        ))}
                        <Button onClick={() => onChange({ ...value, tiers: [...(value.tiers ?? []), { paidFriends: 0, rateBasisPoints: 0 }] })}>添加阶梯</Button>
                    </div>
                </>
            )}
        </div>
    );
}
