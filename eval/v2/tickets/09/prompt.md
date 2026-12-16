要收运费了。在 `src/pricing.js` 加 `shippingFee(store, order)`：

- 按订单里商品的总重量算（`weightGrams × qty` 求和）：1000 克以内（含）8.00 元；超过 1000 克的部分，每 500 克加 3.00 元，不足 500 克按 500 克算。
- 商品金额扣掉折扣以后（`subtotal - discount`）满 199.00 元免运费。
- `orderTotals` 返回值加 `shipping` 字段，`total = subtotal - discount + tax + shipping`。运费不收税。
