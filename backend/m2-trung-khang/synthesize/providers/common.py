"""Đọc key SSM và kiểm tra âm thanh dùng chung cho các provider."""

import os
import time
import urllib.request

from .base import PermanentProviderError, TransientProviderError


MAX_AUDIO_BYTES = 50 * 1024 * 1024
_cached_parameters = {}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Không chuyển API key tới host khác khi provider trả redirect."""

    def redirect_request(self, *args, **kwargs):
        return None


OPENER = urllib.request.build_opener(NoRedirect)


def read_api_key() -> str:
    name = os.environ.get("TTS_API_PARAMETER_NAME")
    if not name:
        raise PermanentProviderError("TTS_NOT_CONFIGURED", "Dịch vụ giọng đọc chưa được cấu hình.")
    return read_parameter(name)


def read_parameter(name, service="TTS"):
    """Reuse each configured value for up to 60 seconds in a warm worker."""
    cached = _cached_parameters.get(name)
    if cached and time.monotonic() < cached[1]:
        return cached[0]
    import boto3
    from botocore.exceptions import BotoCoreError, ClientError

    try:
        response = boto3.client("ssm").get_parameter(Name=name, WithDecryption=True)
    except ClientError as error:
        if error.response["Error"]["Code"] in {"ThrottlingException", "InternalServerError"}:
            raise TransientProviderError(f"{service}_KEY_UNAVAILABLE", "Tạm thời chưa đọc được cấu hình dịch vụ.") from None
        raise PermanentProviderError(f"{service}_NOT_CONFIGURED", "Dịch vụ chưa được cấu hình.") from None
    except BotoCoreError:
        raise TransientProviderError(f"{service}_KEY_UNAVAILABLE", "Tạm thời chưa đọc được cấu hình dịch vụ.") from None
    key = response.get("Parameter", {}).get("Value")
    if not isinstance(key, str) or not key.strip():
        raise PermanentProviderError(f"{service}_NOT_CONFIGURED", "Dịch vụ chưa được cấu hình.")
    value = key.strip()
    _cached_parameters[name] = (value, time.monotonic() + 60)
    return value


def is_mp3(data: bytes) -> bool:
    return data.startswith(b"ID3") or (len(data) >= 2 and data[0] == 0xFF and data[1] & 0xE0 == 0xE0)
