加一个月度销售报表 `monthlySalesCsv(store, month)`（放在 `src/report.js`），`month` 形如 `'2026-11'`。

- 统计在这个月付款的订单（按订单历史里变成 `paid` 的时间，UTC）。付款后又发货、签收、退货的都算；取消了的不算。
- 按商品分类汇总，CSV 表头是 `category,orders,units,revenue`：orders 是包含该分类商品的订单数，units 是件数，revenue 是这些商品行的小计（不算折扣、税和运费）。
- 按 revenue 从高到低排，一样的按分类名排。行之间用 `\n` 分隔，末尾不加换行；没有数据时只有表头。

另外定个规矩：以后所有报表里的金额，一律两位小数加千分位逗号，比如 `1,234.50`。可以在 `src/money.js` 里加个 `formatMoney(cents)` 统一用。CSV 里的金额字段因为带逗号，要加双引号。
