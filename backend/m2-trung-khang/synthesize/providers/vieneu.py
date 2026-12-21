"""VieNeu ONNX CPU voice cloning, lazily loaded and cached per Lambda process."""

import errno
import os
import tempfile
import traceback
from pathlib import Path
from time import monotonic
from zipfile import BadZipFile

from .base import PermanentProviderError
from .mp3 import _frames
from voice_runtime import cache_model_file, install
from voice_clone_manifest import ARTIFACTS, CODEC_REVISION


_MODEL = None


def _fetch_model():
    local = os.environ.get("VOICE_CLONE_MODEL_DIR")
    cache = os.environ.get("VOICE_CLONE_CACHE_DIR")
    if local and Path(local).is_dir():
        model_dir = Path(local)
        os.environ["HF_HOME"] = cache or str(model_dir.parents[3])
        return model_dir
    bucket, prefix = os.environ.get("VOICE_CLONE_MODEL_BUCKET"), os.environ.get("VOICE_CLONE_MODEL_PREFIX", "")
    if not bucket or not prefix:
        raise PermanentProviderError("VOICE_CLONE_MODEL_MISSING", "VieNeu chưa được cài trên máy chủ.")
    import boto3
    from botocore.config import Config

    root = Path("/tmp/voice-clone")
    model_dir, cache_dir = root / "model", root / "hf-cache"
    client = boto3.client("s3", config=Config(signature_version="s3v4", connect_timeout=5, read_timeout=30,
                                             retries={"mode": "standard", "total_max_attempts": 2}))
    from tts_vieneu_runtime import DIGEST, FILES
    try:
        install(client, bucket, prefix, DIGEST)
    except (ValueError, BadZipFile):
        raise PermanentProviderError("VOICE_CLONE_RUNTIME_CHECKSUM", "Gói thư viện VieNeu tải về không hợp lệ.") from None
    for folder, files in ARTIFACTS.items():
        destination = model_dir if folder == "model" else cache_dir / "hub" / f"models--OpenMOSS-Team--MOSS-Audio-Tokenizer-Nano-ONNX" / "snapshots" / CODEC_REVISION
        for name in files:
            key = f"{prefix}/{folder}/{name}"
            path = destination / name
            path.parent.mkdir(parents=True, exist_ok=True)
            try:
                cache_model_file(client, bucket, key, path, FILES[key])
            except (KeyError, ValueError):
                raise PermanentProviderError("VOICE_CLONE_MODEL_CHECKSUM", "Tệp VieNeu tải về không khớp manifest.") from None
    refs = cache_dir / "hub" / "models--OpenMOSS-Team--MOSS-Audio-Tokenizer-Nano-ONNX" / "refs"
    refs.mkdir(parents=True, exist_ok=True)
    (refs / "main").write_text(CODEC_REVISION, encoding="ascii")
    os.environ["HF_HOME"] = str(cache_dir)
    os.environ["HF_HUB_OFFLINE"] = "1"
    return model_dir


def _model():
    global _MODEL
    if _MODEL is None:
        from tts_common.errors import log_json

        start = monotonic()
        model_dir = _fetch_model()
        from vieneu.v3turbo import V3TurboVieNeuTTS

        class LambdaVieNeu(V3TurboVieNeuTTS):
            @staticmethod
            def _preclean_reference_audio(ref_audio, **kwargs):
                # The SDK defaults to Path.home(), which is read-only in Lambda.
                with tempfile.NamedTemporaryFile(prefix="vieneu-clean-", suffix=".wav", delete=False) as sample:
                    output = sample.name
                try:
                    return V3TurboVieNeuTTS._preclean_reference_audio(ref_audio, out_path=output, **kwargs)
                except Exception:
                    Path(output).unlink(missing_ok=True)
                    raise

        _MODEL = LambdaVieNeu(backend="onnx", precision="int8", threads=4,
                        backbone_repo=str(model_dir), onnx_repo=str(model_dir),
                        onnx_dir=str(model_dir / "onnx_int8"))
        log_json(module="M2", operation="voice_clone_initialize", status="DONE", durationMs=round((monotonic() - start) * 1000))
    return _MODEL


class VieNeuProvider:
    def __init__(self, user_id, profile, settings, timeout):
        self.user_id, self.profile, self.settings, self.timeout = user_id, profile, settings, timeout

    def synthesize(self, text, voice, speed):
        if voice != self.profile["voiceProfileId"]:
            raise PermanentProviderError("VOICE_PROFILE_NOT_FOUND", "Không tìm thấy hồ sơ giọng.")
        from tts_common import aws, config
        response = aws.s3().get_object(Bucket=config.JOBS_BUCKET, Key=self.profile["referenceKey"])
        stream = response["Body"]
        try:
            audio = stream.read()
        finally:
            stream.close()
        temp_path = None
        try:
            with tempfile.NamedTemporaryFile(prefix="voice-clone-", suffix=".wav", delete=False) as sample:
                temp_path = sample.name
                sample.write(audio)
            model = _model()
            import lameenc
            import numpy as np
            wave = model.infer(text, ref_audio=temp_path, denoise=self.settings["denoise"],
                               use_ref_codes=self.settings["useRefCodes"], temperature=self.settings["temperature"])
            if speed != 1:
                import librosa
                wave = librosa.effects.time_stretch(wave, rate=speed)
            if wave.ndim != 1 or wave.size == 0 or not np.isfinite(wave).all():
                raise PermanentProviderError("VOICE_CLONE_INVALID_AUDIO", "VieNeu không trả về PCM hợp lệ.")
            pcm = (np.clip(wave, -1, 1) * 32767).astype("<i2").tobytes()
            encoder = lameenc.Encoder(); encoder.set_bit_rate(128); encoder.set_in_sample_rate(48000)
            encoder.set_out_sample_rate(48000); encoder.set_channels(1); encoder.set_quality(2)
            mp3 = bytes(encoder.encode(pcm)) + bytes(encoder.flush())
            if not sum(1 for _ in _frames(mp3)):
                raise PermanentProviderError("VOICE_CLONE_INVALID_AUDIO", "VieNeu không mã hóa được MP3.")
            return mp3
        except PermanentProviderError:
            raise
        except ImportError:
            raise PermanentProviderError("VOICE_CLONE_DEPENDENCY_MISSING", "VieNeu thiếu thư viện cần thiết trên máy chủ. Cài các gói VOICE-02 vào Python đang chạy backend.") from None
        except Exception as error:
            if isinstance(error, OSError) and error.errno == errno.ENOSPC:
                raise PermanentProviderError("VOICE_CLONE_DISK_FULL", "Không đủ dung lượng tạm để tải VieNeu.") from None
            from tts_common.errors import log_json
            log_json(module="M2", operation="voice_clone", status="FAILED",
                     errorType=type(error).__name__, errno=getattr(error, "errno", None),
                     frames=[f"{Path(frame.filename).name}:{frame.name}:{frame.lineno}"
                             for frame in traceback.extract_tb(error.__traceback__)[-5:]])
            raise PermanentProviderError("VOICE_CLONE_FAILED", "VieNeu chưa tạo được audio. Hãy kiểm tra mẫu giọng hoặc thử lại.") from error
        finally:
            if temp_path:
                Path(temp_path).unlink(missing_ok=True)
