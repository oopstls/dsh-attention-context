加一个低库存报表：`src/report.js` 里加 `lowStockReport(store, threshold)`。

- 列出所有在售（active）商品里，可用量低于 `threshold` 的。可用量是各仓 `available` 之和（扣掉已预留的）；没有任何库存记录的商品算 0。
- 每行格式：`<sku> <name> available=<n>`，按可用量从低到高排，一样的按 sku 排。
- 返回多行字符串，用 `\n` 连接，没有结果就返回空字符串。下架的商品不要列。
