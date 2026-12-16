调 PayLane 接口失败时，有些错误可以重试，有些不行。在 `src/paylane.js` 里加 `isRetryable(code)`：按文档里错误码表的说明，可以重试的返回 `true`，其他（包括文档里没有的码）返回 `false`。
