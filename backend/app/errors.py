from fastapi import Request
from fastapi.responses import JSONResponse


class APIError(Exception):
    """统一业务异常，输出 {"error": {"code","message","retriable"}}，见 docs/design/backend/api.md。"""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        status_code: int,
        retriable: bool = False,
        details: dict | None = None,
    ):
        self.code = code
        self.message = message
        self.status_code = status_code
        self.retriable = retriable
        self.details = details or {}


async def api_error_handler(request: Request, exc: APIError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": {
                "code": exc.code,
                "message": exc.message,
                "retriable": exc.retriable,
                **exc.details,
            }
        },
    )


async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    return JSONResponse(
        status_code=500,
        content={"error": {"code": "INTERNAL_ERROR", "message": str(exc), "retriable": False}},
    )
