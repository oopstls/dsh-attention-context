我们要把老店的商品目录并进来。导出文件在 `data/legacy-catalog.csv`（两千多行，格式比较乱）。请新建 `src/importer.js`，导出 `importCatalogCsv(store, text)`，`text` 是整个 CSV 文件的内容。

- 第一行是表头 `sku,name,category,price,weight,status`。字段可能带双引号，引号里可以有逗号，`""` 表示一个双引号字符。没有跨行的字段。
- sku 必须符合我们现在的格式（3 个大写字母-4 位数字），否则跳过，原因记 `bad_sku`。
- price 是元：可以是 `48`、`48.00`，也可以带 `¥` 前缀和千分位，比如 `¥1,299.00`；小数最多两位，不能是负数。不合法的跳过，原因记 `bad_price`。导入时换算成分。
- weight 可以是 `300g`、`0.3kg` 或者纯数字（按克算）。不合法的跳过，原因记 `bad_weight`。
- status 是 `inactive` 的导入为下架（`active: false`），其余（包括空）都是在售。
- 同一个 sku 出现多次，以最后一条合法的为准。已经存在的商品用导入的数据覆盖。
- 检查顺序是 sku → price → weight，一行只记第一个不合法的原因。
- 返回 `{ added, updated, skipped }`：`added` 是导入前不存在的 sku 个数，`updated` 是导入前已存在的 sku 个数（都按不同的 sku 计），`skipped` 是 `[{ line, reason }]`，`line` 是文件里的行号（表头是第 1 行），按行号顺序。
