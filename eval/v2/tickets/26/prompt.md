我们要接入 PayLane 支付网关。它的接口文档在 `docs/paylane-api.md`（比较长，后面几个需求都会用到里面的内容）。

第一步先做请求签名：新建 `src/paylane.js`，导出 `sign(params, secret)`，按文档里的签名规则返回 `sign` 字段的值。`params` 是普通对象，值可能是字符串或数字。
