import type { PaymentProvider } from "./payments";

export type PaymentProvidersResponse = { providers: Array<Omit<PaymentProvider, "paymentMethods"> & { paymentMethods?: PaymentProvider["paymentMethods"] | null }> };

export function normalizePaymentProviders(result: PaymentProvidersResponse) {
    // 原生单一方式渠道未返回扩展列表；在 API 边界补齐，调用方始终接收数组。
    return {
        providers: result.providers.map((provider): PaymentProvider => {
            const ids = provider.paymentMethods ?? (provider.id === "alipay-page-pay" ? ["alipay"] : provider.id === "wechat-native" ? ["wxpay"] : []);
            // 旧版仅提供方式 ID，新版清单提供名称与品牌图标。单渠道无方式时不向订单填充默认值。
            const methods =
                provider.methods ??
                ids.map((id) => {
                    if (id === "alipay") return { id, name: id, icon: "brand:alipay" };
                    if (id === "wxpay") return { id, name: id, icon: "brand:wechat-pay" };
                    return { id, name: id };
                });
            return { ...provider, paymentMethods: ids, methods };
        }),
    };
}
