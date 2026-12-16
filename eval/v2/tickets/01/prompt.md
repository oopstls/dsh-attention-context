订单要开始收税了。税率按客户所在区域：north 9%，east 6%，south 6%，west 3%。

- 在 `src/pricing.js` 加一个 `taxRate(region)`，返回百分比数字（比如 north 返回 9），未知区域抛错。
- `orderTotals` 的返回值加一个 `tax` 字段，`total` 改为 `subtotal - discount + tax`。
- 税基是 `subtotal - discount`，整单算一次税，按 `money.js` 里的舍入规则舍入到分。

改完把现有测试也更新一下，保证 `npm test` 全过。
