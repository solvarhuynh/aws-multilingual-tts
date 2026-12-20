import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request


MAX_KEYS = 5
GEMINI_HOST = "generativelanguage.googleapis.com"


def parse_keys(value):
    keys = tuple(dict.fromkeys(item.strip() for item in value.split(",") if item.strip()))
    if not 1 <= len(keys) <= MAX_KEYS or any(not key.isascii() or not key.isprintable() or " " in key for key in keys):
        raise ValueError("GEMINI_API_KEY accepts one to five comma-separated keys.")
    return keys


def open_request(opener, request, timeout, reserve_fallback=None):
    """Never send the list of keys over the wire. Only a 429 permits another attempt."""
    url = urlsplit(request.full_url)
    if url.scheme != "https" or url.hostname != GEMINI_HOST or url.port not in (443, None):
        raise ValueError("Invalid Gemini endpoint")
    keys = parse_keys(request.get_header("X-goog-api-key", ""))
    deadline = time.monotonic() + timeout
    for index, key in enumerate(keys):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError
        attempt = Request(request.full_url, data=request.data, headers=dict(request.header_items()),
                          method=request.get_method())
        attempt.add_header("x-goog-api-key", key)
        try:
            return opener.open(attempt, timeout=timeout if not index else remaining)
        except HTTPError as error:
            if error.code != 429 or index == len(keys) - 1:
                raise
            if deadline - time.monotonic() < 1 or (reserve_fallback and not reserve_fallback()):
                raise
            error.close()
