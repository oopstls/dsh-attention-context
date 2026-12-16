两件事：

1. `ordersReport` 里的金额，按我们之前定的报表金额格式改一下。
2. 加一个客户对账单 `customerStatement(store, customerId)`（放在 `src/report.js`）：列出这个客户除了 draft 和已取消以外的所有订单，按订单号排，每行 `<订单号> <状态> <金额>`，最后一行是 `TOTAL <合计>`。金额同样用报表格式。
