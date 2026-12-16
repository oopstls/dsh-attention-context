上线会员积分：

- 订单签收（`deliverOrder`）时，客户获得积分：商品金额扣掉折扣后（`subtotal - discount`，不含税和运费）每满 10.00 元得 1 分。积分记在客户的 `points` 字段上（默认 0），订单上用 `points` 字段记这单给了多少分。
- 订单全部退完（变成 `returned`）时，把这单给的积分扣回来；只退了一部分的不扣。
- 在 `src/orders.js` 导出一个 `pointsFor(store, order)`，返回这单能得多少分。
