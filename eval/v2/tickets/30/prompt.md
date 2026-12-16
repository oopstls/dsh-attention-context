加退款申请：`src/paylane.js` 里加 `requestRefund(store, id, amount)`（`amount` 单位是分）。

- 按 PayLane 文档里的退款规则校验，不符合的报错。订单的实付金额就是 `orderTotals` 的 `total`；"付款时间"是订单历史里变成 `paid` 的时间；"现在"用 `store.now()`。
- 通过的话，在订单的 `refunds` 里记一条 `{ amount, at, requested: true }`，并返回这条记录。之前记下的退款（包括回调记的）都算已退金额。

会出三种错误，按这个顺序新增错误码：1. 订单没有成功付款；2. 金额不合法；3. 超过了可退款的期限。
