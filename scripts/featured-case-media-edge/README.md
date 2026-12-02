# 精选案例节点的同域媒体路由

浏览器沿用工程中保存的 `/production-library/case-media/case-…/…` 地址。Worker 从现有 `img.tianyayingxue.cn` 公共 R2 域读取同一个已发布对象，流式返回视频、图片、音频或模型。浏览器可以在本站画布读取像素，播放器可继续按字节拖动。缓存使用公共域原有的 `delivery=20261103` 键。此服务无需 R2 绑定或存储密钥。

只匹配 32 位案例 ID、64 位内容哈希和支持的媒体扩展名。对象缺失或路径为历史别名时，请求交回本站现有来源。成片地址仍由原服务路由。

## 验证与发布

在此目录执行，Node.js 需满足 Wrangler 的版本要求。

```sh
npm install --no-package-lock
npm test
npm run dry-run
```

部署前记录当前主域的代理状态、已有 Worker 路由和版本。Cloudflare Workers 路由需要主域 DNS 记录处于“已代理”状态。当前若为“仅 DNS”，切换代理将影响整个主域，包括 API 和登录，应先核验主站证书、缓存规则及应用入口。生产授权使用已登录的 Wrangler 或限定本账户和本站区域的 Worker 脚本与路由编辑权限。

```sh
npm run deploy
```

上线后在 Cloudflare 路由设置中确认失败模式为 `Fail open (proceed)`。当 Workers 调用额度耗尽时，Cloudflare 将请求转到主站，沿用 Nginx 的同域媒体处理，此时传输会占用主机带宽。

在真实旧工程里打开节点，检查浏览器地址仍是本站、响应含 `X-Yingxue-Media-Delivery: r2-edge`。用 `Range` 取视频中段应返回 `206` 及正确的 `Content-Range`。分别用当前与过期的 `If-Range` 验证分段及整文件响应，再用画布实际读取视频像素。检查成片原跳转、历史别名和其他主站路由。

## 回退

若本次首次添加，移除路由 `tianyayingxue.cn/production-library/case-media/case-*` 即可恢复原站 Nginx 处理。若该路由原已配置，恢复部署前记录的路由绑定和 Worker 版本。只有本次同时改变了主域 DNS 代理状态时，才按记录恢复该状态。上述回退无需修改旧工程、媒体对象或数据库。
