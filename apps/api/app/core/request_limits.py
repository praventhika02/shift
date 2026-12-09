from starlette.requests import Request
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.errors import error_response

JSON_LIMIT = 262144


class WorkflowRequestLimit:
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] != "http"
            or scope["method"] != "POST"
            or not scope["path"].startswith("/api/v1/")
            or scope["path"].rstrip("/") == "/api/v1/coursework/upload"
            or scope["path"].startswith("/api/v1/peer/upload/")
        ):
            await self.app(scope, receive, send)
            return

        body = bytearray()
        while True:
            event = await receive()
            if event["type"] != "http.request":
                return
            chunk = event.get("body", b"")
            if len(body) + len(chunk) > JSON_LIMIT:
                response = error_response(
                    Request(scope), 413, "request_limit", "The workflow request is too large."
                )
                await response(scope, receive, send)
                return
            body.extend(chunk)
            if not event.get("more_body", False):
                break

        sent = False

        async def replay() -> Message:
            nonlocal sent
            if sent:
                return await receive()
            sent = True
            return {"type": "http.request", "body": bytes(body), "more_body": False}

        await self.app(scope, replay, send)
