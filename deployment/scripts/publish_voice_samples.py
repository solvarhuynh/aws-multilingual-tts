"""Publish short, reusable samples for the voice catalog. Defaults to a dry run."""

import argparse
import os
import re
import sys

if __package__:
    from . import azure
else:
    import azure
from providers.base import PermanentProviderError, TransientProviderError
from providers.mp3 import _frames
from tts_common.voices import gemini_registry, load_registry, polly_registry


PREFIX = "voice-samples/v1"
LIMIT = 30
MAX_BYTES = 128 * 1024
SENTENCES = {
    "vi": "Xin chào, chúc bạn một ngày tốt lành.",
    "en": "Hello. I hope you're having a lovely day.",
    "ja": "こんにちは。今日もすてきな一日を。",
    "ko": "안녕하세요. 좋은 하루 보내세요.",
    "fr": "Bonjour. Je vous souhaite une belle journée.",
    "es": "Hola. Que tengas un buen día.",
    "de": "Hallo. Ich wünsche Ihnen einen schönen Tag.",
    "zh": "你好，祝你今天愉快。",
    "th": "สวัสดี ขอให้วันนี้เป็นวันที่ดี",
    "id": "Halo. Semoga hari Anda menyenangkan.",
}


def choices(polly, voices):
    selected = list(voices)
    if polly:
        selected.extend(f"polly/{lang}/{voice['id']}"
                        for lang, item in polly_registry().items() for voice in item["voices"])
    selected = tuple(dict.fromkeys(selected))
    if not 1 <= len(selected) <= LIMIT:
        raise ValueError(f"Chọn từ 1 đến {LIMIT} mẫu mỗi lần.")
    result = []
    for value in selected:
        match = re.fullmatch(r"(polly|azure|gemini)/([A-Za-z0-9-]{2,30})/([A-Za-z0-9][A-Za-z0-9_-]{0,127})", value)
        if not match or match[2].split("-")[0] not in SENTENCES:
            raise ValueError("Dùng --voice provider/locale/voiceId và chọn locale có câu mẫu.")
        result.append(match.groups())
    return result


def render(provider, lang, voice):
    if provider == "polly":
        from providers.polly import PollyProvider
        engine = PollyProvider(lang, 15)
    elif provider == "azure":
        from providers.azure import AzureSpeechProvider
        engine = AzureSpeechProvider(os.environ["AZURE_SPEECH_REGION"], lang, 15)
    else:
        from providers.gemini import GeminiTTSProvider
        engine = GeminiTTSProvider(lang, 25)
    return engine.synthesize(SENTENCES[lang.split("-")[0]], voice, 1)


def validate_audio(audio):
    if not 0 < len(audio) <= MAX_BYTES:
        raise ValueError("Kích thước MP3 mẫu vượt giới hạn hoặc tệp rỗng.")
    duration = sum((1152 if version == 3 else 576) / rate for _, (version, rate, _mono), _ in _frames(audio))
    if not 0.25 <= duration <= 8:
        raise ValueError("MP3 mẫu phải dài từ 0,25 đến 8 giây.")


def publish(account, bucket, selected):
    saved = skipped = 0
    for provider, lang, voice in selected:
        key = f"{PREFIX}/{provider}/{lang}/{voice}.mp3"
        target = {"Bucket": bucket, "Key": key, "ExpectedBucketOwner": account}
        try:
            existing = azure.aws("s3", "head_object", payload=target)
        except azure.AwsError as error:
            if error.code not in {"404", "NotFound", "NoSuchKey"}:
                raise
        else:
            if existing.get("ContentType") != "audio/mpeg" or not 0 < existing.get("ContentLength", 0) <= MAX_BYTES:
                raise ValueError(f"Object có sẵn không phải mẫu MP3 hợp lệ: {key}")
            print("SKIP", key)
            skipped += 1
            continue
        audio = render(provider, lang, voice)
        validate_audio(audio)
        try:
            azure.aws("s3", "put_object", payload={**target, "Body": audio, "IfNoneMatch": "*",
                      "ContentType": "audio/mpeg", "CacheControl": "public, max-age=31536000, immutable",
                      "ServerSideEncryption": "AES256"})
        except azure.AwsError as error:
            if error.code not in {"412", "PreconditionFailed"}:
                raise
            print("SKIP vừa có mẫu từ lần xuất bản khác", key)
            skipped += 1
            continue
        print("PASS", key, len(audio), "bytes")
        saved += 1
    print(f"Đã xuất bản {saved} mẫu, dùng lại {skipped} mẫu. Nếu web đã mở, invalidation /voice-samples/* sẽ xóa lỗi 403 đã cache.")


def settings(stack, selected):
    parameters = {item["ParameterKey"]: item.get("ParameterValue", "") for item in stack["Parameters"]}
    outputs = {item["OutputKey"]: item["OutputValue"] for item in stack["Outputs"]}
    if not outputs.get("WebBucketName") or not outputs.get("JobsBucketName"):
        raise ValueError("Stack chưa có đủ bucket hosting và jobs.")
    providers = {provider for provider, _, _ in selected}
    registries = {"polly": polly_registry(), "gemini": gemini_registry()}
    if "polly" in providers and parameters.get("EnableAwsServices") != "true":
        raise ValueError("Polly chưa bật trên stack.")
    os.environ["AWS_DEFAULT_REGION"] = azure.AWS_REGION
    if "azure" in providers:
        if parameters.get("TtsProvider") != "azure" or not parameters.get("TtsApiParameterName"):
            raise ValueError("Azure Speech chưa bật trên stack.")
        os.environ.update(TTS_PROVIDER="azure", AZURE_SPEECH_REGION=parameters["AzureSpeechRegion"],
                          TTS_API_PARAMETER_NAME=parameters["TtsApiParameterName"])
        registries["azure"] = load_registry(provider="azure")
    if "gemini" in providers:
        if parameters.get("GeminiTtsEnabled") != "true" or not parameters.get("GeminiApiParameterName"):
            raise ValueError("Gemini TTS chưa bật trên stack.")
        os.environ.update(GEMINI_TTS_ENABLED="true", GEMINI_TTS_MODEL=parameters["GeminiTtsModel"],
                          GEMINI_TTS_API_PARAMETER_NAME=parameters["GeminiApiParameterName"],
                          GEMINI_TTS_DAILY_CALL_LIMIT=parameters["GeminiTtsDailyCallLimit"],
                          JOBS_BUCKET=outputs["JobsBucketName"], VOICE_CLONE_ENABLED="false")
    for provider, lang, voice in selected:
        if not any(item["id"] == voice for item in registries[provider].get(lang, {}).get("voices", [])):
            raise ValueError(f"Giọng không có trong catalog: {provider}/{lang}/{voice}")
    return outputs["WebBucketName"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--polly", action="store_true", help="Chọn toàn bộ 7 giọng Polly Standard trong catalog")
    parser.add_argument("--voice", action="append", default=[], help="Chọn thêm giọng provider/locale/voiceId")
    parser.add_argument("--publish", action="store_true", help="Gọi provider và ghi MP3 mẫu vào bucket web Sydney")
    args = parser.parse_args()
    try:
        selected = choices(args.polly, args.voice)
        if not args.publish:
            for provider, lang, voice in selected:
                print(f"{PREFIX}/{provider}/{lang}/{voice}.mp3")
            return
        account = azure.SYDNEY_ACCOUNT
        if not re.fullmatch(r"[0-9]{12}", account) or azure.aws("sts", "get-caller-identity")["Account"] != account:
            raise ValueError("CloudShell chưa đăng nhập đúng TTS_SYDNEY_ACCOUNT.")
        stack = azure.current_stack()
        if not stack or stack["StackStatus"] not in {"CREATE_COMPLETE", "UPDATE_COMPLETE", "UPDATE_ROLLBACK_COMPLETE"}:
            raise ValueError("Stack Sydney chưa ở trạng thái có thể xuất bản mẫu.")
        publish(account, settings(stack, selected), selected)
    except (PermanentProviderError, TransientProviderError) as error:
        sys.exit(f"FAIL provider {error.code}")
    except (RuntimeError, ValueError) as error:
        sys.exit(f"FAIL {error}")


if __name__ == "__main__":
    main()
