import { queryOptions } from "@tanstack/react-query";
import { getModelCatalog } from "@/services/api/logical-models";
import { isStalledRead } from "@/services/api/request";

// 启动同步与定价页共用同一账号正在读取的系统模型，切换账号时随用户查询清理。
export function modelCatalogQuery(userId?: string) {
    return queryOptions({
        queryKey: ["pricing-model-catalog", userId || null],
        queryFn: getModelCatalog,
        staleTime: 60_000,
        refetchOnWindowFocus: (query) => isStalledRead(query.state.error),
    });
}
