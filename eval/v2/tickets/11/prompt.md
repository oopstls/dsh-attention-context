加个调拨功能：`src/inventory.js` 里加 `transfer(store, sku, from, to, qty)`，把库存从一个仓调到另一个仓（`from` 的 onHand 减、`to` 的 onHand 加）。已经被预留的部分不能调走。

需要报错的情况，按这个顺序新增错误码（规矩照旧）：

1. 数量不是正整数；
2. `from` 和 `to` 是同一个仓；
3. `from` 仓的可用量不够。

仓库不存在、商品不存在的情况沿用现有的错误。
