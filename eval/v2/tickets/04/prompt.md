加会员折扣：gold 打 95 折，platinum 打 92 折，standard 没有折扣。

- 先按小计算等级折扣；优惠券在扣完等级折扣后的金额上算（百分比券按剩余金额算，满减券直接减）。
- 折扣总额不能超过小计，超出的部分从优惠券那边扣掉。
- `orderTotals` 的返回值增加 `tierDiscount` 和 `couponDiscount` 两个字段，`discount` 是两者之和；税照旧按 `subtotal - discount` 算。
