物流要按承运商报价来选。报价表在 `docs/carrier-rates.md`。新建 `src/carriers.js`，导出 `cheapestCarrier(region, grams)`：

- 按报价表找出这个区域、这个重量下最便宜的承运商，返回 `{ carrier, fee }`（`carrier` 用表里的名字，`fee` 单位是分）。
- 不服务这个区域的承运商跳过；一样便宜时按承运商名字的字母顺序取第一个。
- 没有任何承运商能接（比如超重）时返回 `null`。
