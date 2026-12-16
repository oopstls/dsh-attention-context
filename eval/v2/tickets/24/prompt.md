命令行 `src/cli.js` 加几个子命令（数据文件还是第一个参数，输出到标准输出，结尾换行）：

- `statement <客户号>`：打印客户对账单（就是 `customerStatement` 的内容）。
- `daily <YYYY-MM-DD>`：打印日报。
- `import <csv 文件>`：导入商品目录，存回数据文件，打印 `added <a> updated <u> skipped <s>`（s 是跳过的行数）。
- `expire [分钟]`：取消超时未付款的订单（默认 30 分钟），存回数据文件，每行打印一个被取消的订单号；没有就打印 `none`。

不认识的子命令还是退出码 2。
