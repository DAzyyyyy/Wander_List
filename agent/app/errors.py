"""agent 的错误响应，格式和 openapi.yaml 的 Error schema、backend 一致：

    {"error": {"code": "...", "message": "...", "retriable": false}}

之前 agent 用 FastAPI 默认的 {"detail": {...}}，A 的客户端按 error.code 分支会失效。
"""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


class AgentError(Exception):
    def __init__(self, status: int, code: str, message: str, *, retriable: bool = False) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.retriable = retriable


def error_body(code: str, message: str, retriable: bool = False) -> dict:
    return {"error": {"code": code, "message": message, "retriable": retriable}}


_HTTP_CODES = {401: "UNAUTHENTICATED", 404: "NOT_FOUND", 405: "NOT_FOUND"}


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AgentError)
    async def _agent_error(_: Request, e: AgentError) -> JSONResponse:
        return JSONResponse(error_body(e.code, e.message, e.retriable), status_code=e.status)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, e: RequestValidationError) -> JSONResponse:
        first = e.errors()[0] if e.errors() else {}
        where = ".".join(str(x) for x in first.get("loc", []) if x != "body")
        msg = f"{where}: {first.get('msg', '请求格式不对')}" if where else "请求格式不对"
        return JSONResponse(error_body("VALIDATION_ERROR", msg), status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, e: StarletteHTTPException) -> JSONResponse:
        code = _HTTP_CODES.get(e.status_code, "INTERNAL_ERROR")
        return JSONResponse(error_body(code, str(e.detail)), status_code=e.status_code)
