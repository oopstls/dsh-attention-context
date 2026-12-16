支持部分发货：`src/orders.js` 加 `shipLines(store, id, lines)`，`lines` 是 `[{ sku, qty }]`。

- 已付款的订单可以先发一部分。发出的数量从该行预留的仓库里扣（预留和在库都减），没发的部分继续预留着。
- 订单状态变成 `partially_shipped`；等所有商品都发完，状态变成 `shipped`。
- 每次发货在订单上记一条 `shipments: [{ lines, at }]`。
- `partially_shipped` 的订单可以继续 `shipLines`，也可以用原来的 `shipOrder` 把剩下的一次发完。`partially_shipped` 的订单不能取消。

会出两种错误，按这个顺序新增错误码：1. 订单状态不允许发货；2. 发货数量不合法（不是正整数、商品不在订单里，或者超过剩余未发数量）。
