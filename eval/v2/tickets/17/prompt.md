再定个规矩：我们需要审计日志。新建 `src/log.js`，导出 `audit(store, event, fields)`，往 `store.audit` 数组里追加一条 `{ at, event, ...fields }`（`at` 用 `store.now()` 的 ISO 时间；`store.audit` 默认是空数组）。`event` 的命名是 `<模块>.<动作>`。

以后凡是新增的、会改数据的函数，都要记一条审计日志。

先把这两个补上：
- 调拨 `transfer` 成功后记 `inventory.transfer`，字段 `{ sku, from, to, qty }`；
- 改备注 `setNote` 成功后记 `orders.note`，字段 `{ id }`。

失败（抛错）的时候不记。
