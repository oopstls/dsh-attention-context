下单后一直不付款的订单会一直占着库存。加一个 `expireUnpaid(store, minutes = 30)`（放在 `src/orders.js`）：

- 把状态还是 `placed`、并且距离下单（变成 `placed` 的时间）已经超过 `minutes` 分钟的订单取消掉，"现在"用 `store.now()`。正好等于 `minutes` 分钟的不算超过。
- 取消时释放预留的库存，历史记录里这一条写成 `{ status: 'cancelled', at, reason: 'expired' }`。
- 返回被取消的订单号数组，按订单号排序。
