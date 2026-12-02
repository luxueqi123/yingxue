## 商户配置

在同一 PayPal Live 商户及 REST 应用中取得 Merchant ID、Client ID、Secret 和 Webhook ID。商户须具有实际在线收款权限。后台将 Secret 加密保存。商品以人民币报价时，映雪需要先配置 USD/CNY 汇率。用户支付的币种和金额以该订单创建时的报价为准。

## 订单与回调

插件通过服务端创建 PayPal 订单，买家在 PayPal 页面批准。映雪按本地订单编号、PayPal 订单编号、商户、金额和币种核对扣款结果，同一笔扣款只发放一次权益。

在 Live 应用的 Webhooks 中添加映雪后台显示的 HTTPS 地址，路径为 `/api/payments/notify/paypal-checkout`。订阅 `CHECKOUT.ORDER.APPROVED` 和 `PAYMENT.CAPTURE.COMPLETED`，再将该 Webhook ID 填入映雪。买家返回页面和浏览器显示成功均不能作为到账凭据。购买指定周期的会员或团队席位是该订单的一次付款。

日账单使用 PayPal Transaction Search。对账前须为同一应用开通交易搜索权限，交易可能在数小时后出现在报表中。

## 会员自动续费

在同一 Live 应用另设通知地址 `/api/payments/notify/paypal-subscriptions`，订阅 `BILLING.SUBSCRIPTION.ACTIVATED`、`UPDATED`、`SUSPENDED`、`CANCELLED`、`EXPIRED`、`PAYMENT.FAILED`（均使用 `BILLING.SUBSCRIPTION.` 前缀），以及 `PAYMENT.SALE.COMPLETED`、`PAYMENT.SALE.REFUNDED`、`PAYMENT.SALE.REVERSED`。将该通知编号填入订阅专用配置，再启用自动续费。

买家在 PayPal 确认本站显示的美元价格与周期，可以在映雪会员页取消后续扣款。有已付费的个人会员周期时，从该周期结束后开始新协议。映雪以正式交易明细核对签约归属、币种和实付金额，按唯一交易号发放权益。

<!-- YINGCE_MANIFEST_CONTRACT_START -->
## Manifest 完整接口定义

以下 JSON 与插件包内实际 `manifest.json` 逐字段一致，覆盖插件身份、权限、配置、鉴权、参数、校验、创建、Agent、查询、取消、结果下载、响应和 Agent 响应映射。`documentation` 字段的值就是当前完整文档；为避免文档在自身内部无限递归，JSON 中仅用等义占位文本表示正文。

```json
{
  "apiVersion": "yingce.plugin/v1",
  "id": "yingxue-payment-paypal",
  "name": "PayPal Checkout",
  "version": "1.1.0",
  "author": "映雪",
  "description": "美元收款，通过 PayPal 收银台完成支付。",
  "enabled": true,
  "installable": true,
  "runtime": {
    "backend": "rpc",
    "backendEntry": "backend/provider"
  },
  "surfaces": [
    "wallet",
    "settings"
  ],
  "permissions": [
    "payment.create",
    "payment.query",
    "payment.close",
    "payment.reconcile"
  ],
  "configuration": {
    "fields": [
      {
        "name": "publicBaseUrl",
        "type": "url",
        "label": "网站公网地址",
        "required": true,
        "description": "用户在 PayPal 确认付款后返回的映雪 HTTPS 网站。"
      },
      {
        "name": "merchantId",
        "type": "string",
        "label": "PayPal Merchant ID",
        "required": true,
        "description": "PayPal 商户资料中的商家编号，用于核对实际收款方。"
      },
      {
        "name": "clientId",
        "type": "string",
        "label": "Live Client ID",
        "required": true
      },
      {
        "name": "clientSecret",
        "type": "password",
        "label": "Live Secret",
        "required": true,
        "secret": true
      },
      {
        "name": "webhookId",
        "type": "string",
        "label": "Live Webhook ID",
        "required": true,
        "description": "选择同一 Live 应用的 Webhook，订阅 CHECKOUT.ORDER.APPROVED 和 PAYMENT.CAPTURE.COMPLETED。"
      },
      {
        "name": "subscriptionsEnabled",
        "type": "string",
        "label": "允许会员签约自动续费",
        "default": "false",
        "values": [
          "false",
          "true"
        ]
      },
      {
        "name": "subscriptionWebhookId",
        "type": "string",
        "label": "订阅专用 Live Webhook ID",
        "description": "启用自动续费时，填写 /api/payments/notify/paypal-subscriptions 的通知编号。"
      },
      {
        "name": "settlementCurrency",
        "type": "string",
        "label": "结算币种",
        "required": true,
        "default": "USD",
        "values": [
          "USD"
        ]
      }
    ]
  },
  "contributes": {
    "paymentProviders": [
      {
        "id": "paypal-checkout",
        "label": "PayPal",
        "icon": "brand:paypal",
        "checkoutMode": "redirect",
        "identityFields": [
          "merchantId",
          "clientId"
        ],
        "expiryPolicy": {
          "defaultMinutes": 30,
          "minMinutes": 5,
          "maxMinutes": 180
        },
        "notificationSuccess": {
          "status": 200,
          "contentType": "text/plain",
          "body": "OK"
        },
        "notificationFailure": {
          "status": 400,
          "contentType": "text/plain",
          "body": "Invalid notification"
        }
      }
    ]
  },
  "documentation": "<当前插件的完整 documentation，由 README.md 与 docs/interface.md 拼接而成；为避免 JSON 递归，此处不重复展开正文。>"
}
```
<!-- YINGCE_MANIFEST_CONTRACT_END -->
