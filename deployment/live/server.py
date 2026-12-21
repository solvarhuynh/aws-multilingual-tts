"""Sydney Live relay. Synthesis goes through the existing API with the caller's access code."""

import json
import logging
import os
import re
import threading
from http import HTTPStatus
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from websockets.exceptions import ConnectionClosed
from websockets.sync.server import serve as listen

from deployment.local.runtime import live, live_speech
from deployment.local.runtime.websocket import WebSocketClosed

LOG = logging.getLogger("tts.live")
JSON_LIMIT = 2 * 1024 * 1024


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class SydneySession:
    def __init__(self, url, token, usage, values):
        self.url = url
        self.token = token
        self.live_usage = usage
        self.values = values
        self.http = build_opener(NoRedirect())

    def call_api(self, method, path, *, body=None, headers=None):
        if not (
            (method == "GET" and (path == "/voices" or re.fullmatch(r"/jobs/[A-Za-z0-9_-]{1,80}", path)))
            or (method == "POST" and path == "/synthesize")
        ):
            raise ValueError("Invalid Live API operation")
        request = Request(self.url + path, method=method,
                          headers={**(headers or {}), "X-Demo-Token": self.token},
                          data=json.dumps(body, ensure_ascii=False).encode() if body is not None else None)
        try:
            response = self.http.open(request, timeout=8)
        except HTTPError as error:
            response = error
        with response:
            raw = response.read(JSON_LIMIT + 1)
            if len(raw) > JSON_LIMIT:
                raise ValueError("Live API response too large")
            return response.code, json.loads(raw)


class Socket:
    def __init__(self, connection):
        self.connection = connection
        self.starting = True

    def recv(self):
        try:
            message = self.connection.recv(timeout=15 if self.starting else None)
        except (TimeoutError, ConnectionClosed) as error:
            raise WebSocketClosed() from error
        self.starting = False
        return (1, message.encode()) if isinstance(message, str) else (2, message)

    def send_text(self, message):
        try:
            self.connection.send(message)
        except ConnectionClosed as error:
            raise WebSocketClosed() from error

    def close(self, code, reason):
        self.connection.close(code, reason)


def authenticate(start, *, url, usage, read_key, model):
    token = start.get("token")
    if not isinstance(token, str) or not token or len(token) > 256 or any(not 33 <= ord(char) <= 126 for char in token):
        raise live.LiveError("LIVE_UNAUTHORIZED", "Nhập mã truy cập trong Cài đặt rồi thử lại.", status=401)
    session = SydneySession(url, token, usage, {"GEMINI_LIVE_MODEL": model})
    step = "catalog"
    try:
        status, catalog = session.call_api("GET", "/voices")
        if status in (401, 403):
            raise live.LiveError("LIVE_UNAUTHORIZED", "Mã truy cập chưa hợp lệ. Kiểm tra lại trong Cài đặt.", status=401)
        if status != 200 or not isinstance(catalog, dict):
            LOG.warning("Live catalog returned HTTP %s", status)
            raise ValueError("Voice catalog unavailable")
        step = "parameter-store"
        session.values["GEMINI_API_KEY"] = read_key()
        return session
    except (URLError, ValueError, OSError, BotoCoreError, ClientError) as error:
        code = error.response.get("Error", {}).get("Code") if isinstance(error, ClientError) else type(error).__name__
        LOG.warning("Live startup failed at %s (%s)", step, code)
        raise live.LiveError("LIVE_UNAVAILABLE", "Chưa kết nối được dịch vụ Live. Hãy thử lại.",
                             retryable=True, status=503) from None


def main():
    domain = os.environ["WEB_DOMAIN"]
    url = os.environ["TTS_HTTP_API"].rstrip("/")
    if not re.fullmatch(r"https://[a-z0-9]+\.execute-api\.ap-southeast-2\.amazonaws\.com", url):
        raise ValueError("Invalid Sydney HTTP API base")
    ssm = boto3.client("ssm", region_name="ap-southeast-2", config=Config(
        connect_timeout=4, read_timeout=6, retries={"total_max_attempts": 2}))
    usage = live.LiveUsage(int(os.environ.get("LIVE_DAILY_MINUTES", "20")))
    slots = threading.BoundedSemaphore(4)

    def read_key():
        return ssm.get_parameter(Name=os.environ["GEMINI_PARAMETER"], WithDecryption=True)["Parameter"]["Value"]

    def request(connection, req):
        if req.path != "/live":
            return connection.respond(HTTPStatus.NOT_FOUND, "Not found")
        if req.headers.get("Upgrade", "").lower() != "websocket":
            return connection.respond(HTTPStatus.OK, "TTS Live ready")

    def handler(connection):
        socket = Socket(connection)
        if not slots.acquire(blocking=False):
            socket.send_text(json.dumps(live.LiveError("LIVE_BUSY", "Đang có phiên Live khác chạy.", status=429).event()))
            return
        try:
            live.serve(None, socket, {}, speech=live_speech, authenticate=lambda start: authenticate(
                start, url=url, usage=usage, read_key=read_key, model="gemini-3.8-live"),
                log=lambda record: LOG.info("%s", json.dumps(record)))
        finally:
            slots.release()

    origins = [f"https://{domain}", "http://127.0.0.1:5173", "http://localhost:5173",
               "http://127.0.0.1:8081", "http://localhost:8081", None]
    with listen(handler, "0.0.0.0", 8080, origins=origins,
                process_request=request, max_size=64 * 1024, compression=None,
                open_timeout=6, close_timeout=2, ping_interval=10, logger=LOG) as server:
        server.serve_forever()


if __name__ == "__main__":
    logging.basicConfig(level=logging.WARNING)
    main()
