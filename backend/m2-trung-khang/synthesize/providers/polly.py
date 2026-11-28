from functools import lru_cache
from xml.sax.saxutils import escape

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from .base import PermanentProviderError, TransientProviderError
from .common import is_mp3


@lru_cache(maxsize=8)
def polly_client(timeout):
    connection_budget = min(3, timeout / 3)
    return boto3.client("polly", config=Config(
        connect_timeout=connection_budget,
        read_timeout=timeout - connection_budget,
        retries={"total_max_attempts": 1},
    ))


class PollyProvider:
    def __init__(self, language, timeout):
        self.language = language
        self.client = polly_client(max(1, int(timeout)))

    def synthesize(self, text, voice, speed):
        if speed != 1:
            text = f'<speak><prosody rate="{round(speed * 100)}%">{escape(text)}</prosody></speak>'
        try:
            response = self.client.synthesize_speech(
                Engine="standard", LanguageCode=self.language, VoiceId=voice,
                Text=text, TextType="text" if speed == 1 else "ssml",
                OutputFormat="mp3", SampleRate="22050",
            )
            with response["AudioStream"] as audio:
                data = audio.read(8 * 1024 * 1024 + 1)
        except ClientError as error:
            code = error.response["Error"]["Code"]
            if code in {"ThrottlingException", "TooManyRequestsException", "Throttling"}:
                raise TransientProviderError("POLLY_THROTTLED", "Amazon Polly đang giới hạn lượt gọi.", retry_safe=True) from None
            if code in {"AccessDenied", "AccessDeniedException", "UnrecognizedClientException"}:
                raise PermanentProviderError("PROVIDER_AUTH", "Lambda chưa có quyền tạo giọng Amazon Polly.") from None
            raise PermanentProviderError("POLLY_REJECTED", "Amazon Polly chưa xử lý được yêu cầu tạo giọng.") from None
        except BotoCoreError:
            raise PermanentProviderError("POLLY_CONNECTION", "Kết nối Amazon Polly bị gián đoạn.") from None
        if len(data) > 8 * 1024 * 1024 or not is_mp3(data):
            raise PermanentProviderError("INVALID_AUDIO", "Amazon Polly không trả về tệp MP3 hợp lệ.")
        return data
