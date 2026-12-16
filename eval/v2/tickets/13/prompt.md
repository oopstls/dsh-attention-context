质检不合格的退货不能再卖了。给 `returnOrder` 加第四个参数 `options`：

- 传 `{ damaged: true }` 时，这批退货不进可售库存，而是记在主仓那一行库存的 `damaged` 计数上（库存行加一个 `damaged` 字段，默认 0）。
- 这类退货在 `returns` 记录里也标上 `damaged: true`。它们照样算作已退的数量，全部退完订单一样变成 `returned`。
- `stockReport` 每行末尾加上 ` damaged=<n>`。
