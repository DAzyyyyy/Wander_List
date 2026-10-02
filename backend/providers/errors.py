"""Provider 层自己的异常，不依赖 backend 的 app 包。

这样 providers 可以被 agent 服务原样复用。字段和 app.errors.APIError 一致，
backend 用同一个 api_error_handler 处理（见 app/main.py），对外的错误格式不变。
"""


class ProviderError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        *,
        status_code: int = 502,
        retriable: bool = False,
        details: dict | None = None,
    ):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.retriable = retriable
        self.details = details or {}
