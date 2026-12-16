定个规矩：以后新增的错误统一用一个新的工具函数 `codedError(module, n, message)`（放在 `src/errors.js`），错误码格式是 `E_<模块名大写>_<三位编号>`，比如 `E_INVENTORY_001`。编号按模块各自从 001 开始，按新增的先后顺序往下排。模块名就用文件名（inventory、orders、pricing 这样）。已有的错误码不用动。

这次先做一个：`receive` 现在收到 0、负数或者小数数量都不报错，改成报错，用 `E_INVENTORY_001`。仓库不存在的情况保持原来的错误不变。
