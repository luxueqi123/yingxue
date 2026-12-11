import { InputNumber } from "antd";
import { Calculator, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

const MONTHLY_PRESETS = [50, 150, 500, 1200] as const;

const PROTOCOLS = [
    ["OpenAI 兼容", "支持官方 OpenAI、OneAPI、NewAPI 与任意兼容网关及自定义 Header"],
    ["Google Gemini 原生", "直连 Gemini 多模态视觉与视频接口，释放最新模型能力"],
    ["Anthropic Claude", "适合长剧本拆解、分镜编写与画布智能 Agent 编排"],
    ["自研 / 私有协议", "兼容企业私有部署接口与定制化协议插件"],
] as const;

export function PricingStudioCalculator() {
    const [monthlyCount, setMonthlyCount] = useState<number>(150);
    const [platformUnitPrice, setPlatformUnitPrice] = useState<number>(3.5);
    const [byokUnitPrice, setByokUnitPrice] = useState<number>(1.8);

    const safeCount = Math.max(0, monthlyCount || 0);
    const platformTotal = safeCount * Math.max(0, platformUnitPrice || 0);
    const byokTotal = safeCount * Math.max(0, byokUnitPrice || 0);
    const savedMonthly = Math.max(0, platformTotal - byokTotal);

    return (
        <section className="mx-auto mt-8 w-full max-w-5xl space-y-6">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {PROTOCOLS.map(([name, desc]) => (
                    <article key={name} className="rounded-2xl border border-border bg-surface p-4">
                        <h3 className="text-sm font-semibold">{name}</h3>
                        <p className="mt-1.5 text-xs leading-5 text-foreground/65">{desc}</p>
                    </article>
                ))}
            </div>

            <div className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-4">
                    <div className="flex items-center gap-2.5">
                        <span className="inline-flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                            <Calculator className="size-4" aria-hidden />
                        </span>
                        <div>
                            <h3 className="text-base font-semibold">创作预算计算器</h3>
                            <p className="text-xs text-foreground/65">按你的月均生成规模，直观对比平台计费与自带渠道（0% 抽成）的每月成本</p>
                        </div>
                    </div>
                    <Link to="/api-keys" className="text-sm font-medium underline underline-offset-4">
                        前往配置自带模型 →
                    </Link>
                </div>

                <div className="mt-5 grid gap-5 lg:grid-cols-3">
                    <div className="space-y-2.5">
                        <label className="block text-sm font-medium">预计每月生成结果数</label>
                        <div className="flex flex-wrap gap-1.5">
                            {MONTHLY_PRESETS.map((value) => (
                                <button
                                    key={value}
                                    type="button"
                                    className={`h-8 rounded-full border px-3 text-xs font-medium transition-colors ${monthlyCount === value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface-subtle text-foreground/75 hover:bg-surface-hover"}`}
                                    onClick={() => setMonthlyCount(value)}
                                >
                                    {value} 次/月
                                </button>
                            ))}
                        </div>
                        <InputNumber min={10} max={50000} step={10} value={monthlyCount} onChange={(value) => setMonthlyCount(Number(value ?? 0))} className="!w-full" />
                    </div>

                    <div className="space-y-3">
                        <label className="block text-sm font-medium">
                            参考单次综合成本（元 / 次）
                            <InputNumber min={0} max={500} step={0.5} precision={2} value={platformUnitPrice} onChange={(value) => setPlatformUnitPrice(Number(value ?? 0))} className="mt-1.5 !w-full" />
                        </label>
                        <label className="block text-sm font-medium">
                            自带渠道单次成本（元 / 次）
                            <InputNumber min={0} max={500} step={0.5} precision={2} value={byokUnitPrice} onChange={(value) => setByokUnitPrice(Number(value ?? 0))} className="mt-1.5 !w-full" />
                        </label>
                    </div>

                    <div className="flex flex-col justify-between rounded-xl border border-border bg-surface-subtle p-4">
                        <div className="space-y-2 text-sm">
                            <div className="flex items-center justify-between">
                                <span className="text-foreground/65">参考月度开销</span>
                                <strong className="tabular-nums">¥{platformTotal.toFixed(2)}</strong>
                            </div>
                            <div className="flex items-center justify-between">
                                <span className="text-foreground/65">自带渠道直付</span>
                                <strong className="tabular-nums">¥{byokTotal.toFixed(2)}</strong>
                            </div>
                            <div className="flex items-center justify-between border-t border-border pt-2">
                                <span className="font-medium">预计每月节省</span>
                                <strong className="text-lg tabular-nums text-emerald-600 dark:text-emerald-400">¥{savedMonthly.toFixed(2)}</strong>
                            </div>
                        </div>
                        <p className="mt-3 flex items-center gap-1.5 text-xs text-foreground/60">
                            <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
                            自带渠道 0% 平台抽成 · 0 积分消耗，密钥仅用于转发
                        </p>
                    </div>
                </div>
            </div>
        </section>
    );
}
