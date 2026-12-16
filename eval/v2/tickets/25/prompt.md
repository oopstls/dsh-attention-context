12 月 5 日支付网关出了问题，重试导致有些订单被重复扣了款。支付日志在 `logs/payments-2026-12-05.log`。

- `result=ok` 的那次肯定扣成了。
- `result=timeout` 的那次不一定，以当天末尾的结算记录为准：出现在 `settlement ... status=captured` 里的交易号就是扣成了。
- `gateway_502` 的没扣成。

找出被成功扣款超过一次的订单，算出多扣的总金额（每单多扣的次数 × 金额，单位分），写到 `answers/t25.json`，格式：`{"orders": ["O7...", ...], "overchargedCents": 12345}`，订单号排好序。
