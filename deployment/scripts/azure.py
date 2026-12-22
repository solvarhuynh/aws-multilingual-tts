"""Cấu hình/chuyển stack tts-dev sang Azure; chỉ chạy thủ công trong CloudShell.

python3 deployment/scripts/azure.py configure   # Nhập key kín, kiểm voices, lưu SSM riêng
python3 deployment/scripts/azure.py plan        # Tạo/cập nhật stack bằng changeset, chưa thực thi
python3 deployment/scripts/azure.py apply       # Thực thi changeset đã xem
python3 deployment/scripts/azure.py status      # Chỉ đọc cấu hình Lambda
"""

import argparse
from contextlib import contextmanager
import getpass
import hashlib
import json
import os
import secrets
import re
import subprocess
import shutil
import sys
import time
import tempfile
import zipfile
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REGISTRY_SOURCE = ROOT / "backend/m2-trung-khang/config"
REGISTRY_LAYER = ROOT / "backend/m3-trung-duc/common/python/tts_common"
WORKER = ROOT / "backend/m2-trung-khang/synthesize"
sys.path.insert(0, str(WORKER))
sys.path.insert(0, str(REGISTRY_LAYER.parent))
from tts_common.gemini_rotation import parse_keys
from voice_clone_manifest import model_prefix, verify_manifest

SYDNEY_ACCOUNT = os.environ.get("TTS_SYDNEY_ACCOUNT", "")
AWS_REGION = "ap-southeast-2" if SYDNEY_ACCOUNT else "us-east-1"
ENV = "sydney" if SYDNEY_ACCOUNT else "dev"
STACK = f"tts-{ENV}"
STATE_DIR = Path.home() / f".tts-sydney-{SYDNEY_ACCOUNT}" if SYDNEY_ACCOUNT else Path.home()
STATE_PATH = STATE_DIR / ".tts-azure.json"
TRANSLATOR_STATE = STATE_DIR / ".tts-translator.json"
TOKEN_PATH = STATE_DIR / ".tts-demo-token"
PARAMETER_PREFIX = f"/tts/{ENV}/"
PARAMETER = PARAMETER_PREFIX + "azure-speech"
TRANSLATOR_PARAMETER = PARAMETER_PREFIX + "azure-translator"
GEMINI_PARAMETER = PARAMETER_PREFIX + "gemini"
PREFERRED = {
    "vi-VN": ("vi-VN-HoaiMyNeural", "vi-VN-NamMinhNeural"),
    "en-US": ("en-US-JennyNeural", "en-US-GuyNeural"),
    "ja-JP": ("ja-JP-NanamiNeural", "ja-JP-KeitaNeural"),
}
VI_NAMES = {"vi-VN-HoaiMyNeural": "Hoài My", "vi-VN-NamMinhNeural": "Nam Minh"}
# Chỉ Azure có giọng riêng cho Đài Loan và tiếng Quảng Đông; đặt ngay sau tiếng Trung đại lục.
AZURE_EXTRA_LANGUAGES = ("zh-TW", "zh-HK")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class AwsError(RuntimeError):
    def __init__(self, code, message):
        self.code = code
        super().__init__(f"AWS {code}" + (f": {message}" if message else ""))


def aws(*args, payload=None, parse_json=True):
    """Payload dùng SDK trong memory; CLI chỉ dành cho các lệnh không chứa key."""
    if payload is not None:
        import boto3
        from botocore.exceptions import BotoCoreError, ClientError, ParamValidationError

        try:
            client = boto3.client(args[0], region_name=AWS_REGION)
            return getattr(client, args[1].replace("-", "_"))(**payload)
        except ParamValidationError as error:
            # Validation report có thể phản chiếu Value: chỉ hiện tên field thiếu/sai.
            fields = re.findall(r'(?:Missing required parameter in input:|Unknown parameter in input:) "([A-Za-z0-9_.]+)"', str(error))
            suffix = ": " + ", ".join(fields) if fields else "; tham số gửi SDK chưa hợp lệ"
            raise RuntimeError("AWS PARAMETER_VALIDATION" + suffix) from None
        except ClientError as error:
            detail = error.response.get("Error", {})
            code = detail.get("Code", "REQUEST_FAILED")
            code = code if re.fullmatch(r"[A-Za-z0-9_.-]{1,80}", code) else "REQUEST_FAILED"
            message = str(detail.get("Message", ""))
            # Không in toàn response/request; che Value trước khi hiện thông báo service.
            secret_values = [payload.get("Value"), *[p.get("ParameterValue") for p in payload.get("Parameters", [])
                                                    if p.get("ParameterKey") in ("DemoToken", "MemberAccess")]]
            for secret in secret_values:
                if isinstance(secret, str) and secret:
                    message = message.replace(secret, "[REDACTED]")
            message = re.sub(r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b", "[REDACTED]", message)
            message = " ".join(message.split())[:300]
            raise AwsError(code, message) from None
        except BotoCoreError:
            raise RuntimeError("AWS SDK_CONNECTION_FAILED; kiểm tra phiên CloudShell") from None
    command = ["aws", *args, "--region", AWS_REGION, "--output", "json", "--no-cli-pager"]
    result = subprocess.run(command, text=True, capture_output=True)
    if result.returncode:
        # Không in stderr tùy ý: có thể chứa payload hoặc token trong các lệnh khác.
        match = re.search(r"\(([A-Za-z0-9_.-]+)\)", result.stderr)
        raise RuntimeError("AWS " + (match.group(1) if match else "COMMAND_FAILED"))
    return json.loads(result.stdout) if parse_json and result.stdout.strip() else {}


def azure_targets(base_languages):
    """Danh sách ngôn ngữ cần lấy giọng: registry gốc thêm các biến thể tiếng Trung của Azure."""
    targets = [lang for lang in base_languages if lang not in AZURE_EXTRA_LANGUAGES]
    position = targets.index("cmn-CN") + 1 if "cmn-CN" in targets else len(targets)
    return targets[:position] + list(AZURE_EXTRA_LANGUAGES) + targets[position:]


def build_registry(items, target_languages, region):
    """Chỉ lấy giọng Neural GA trả về từ endpoint của key/vùng vừa kiểm tra."""
    if not isinstance(items, list):
        raise ValueError("Azure voices response must be a list")
    registry = {"_status": "VOICES_API_VERIFIED; synthesis must be tested separately", "_region": region}
    for lang in target_languages:
        if lang.startswith("_"):
            continue
        locale = "zh-CN" if lang == "cmn-CN" else lang
        candidates = [v for v in items if isinstance(v, dict) and v.get("Locale") == locale
                      and v.get("Status") == "GA" and v.get("VoiceType") == "Neural"
                      and v.get("Gender") in {"Female", "Male"}
                      and isinstance(v.get("ShortName"), str)
                      and re.fullmatch(re.escape(locale) + r"-[A-Za-z0-9]+Neural", v["ShortName"])
                      and "Multilingual" not in v["ShortName"]]
        preferred = PREFERRED.get(lang, ())
        candidates.sort(key=lambda v: (preferred.index(v["ShortName"]) if v["ShortName"] in preferred else len(preferred), v["ShortName"]))
        selected = []
        for gender in ("Female", "Male"):
            voice = next((v for v in candidates if v["Gender"] == gender), None)
            if voice:
                selected.append({"id": voice["ShortName"], "gender": "F" if gender == "Female" else "M",
                                 "name": VI_NAMES.get(voice["ShortName"]) or voice.get("LocalName") or voice.get("DisplayName") or voice["ShortName"],
                                 "styles": sorted({style for style in (voice.get("StyleList") if isinstance(voice.get("StyleList"), list) else [])
                                                   if isinstance(style, str) and re.fullmatch(r"[a-z][a-z0-9_-]{0,59}", style)})})
        if selected:
            registry[lang] = {"provider": "azure", "engine": None, "languageCode": locale,
                              "speedRange": [0.7, 1.2], "voices": selected}
    if not all(lang in registry for lang in PREFERRED):
        raise ValueError("Azure chưa trả đủ giọng Việt, Anh và Nhật; chưa bật provider")
    return registry


def save_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    path.chmod(0o600)


def fetch_registry(region, key):
    if not re.fullmatch(r"[a-z][a-z0-9]{1,39}", region):
        raise ValueError("Region chưa hợp lệ")
    if not key:
        raise ValueError("Chưa nhập key")
    request = urllib.request.Request(f"https://{region}.tts.speech.microsoft.com/cognitiveservices/voices/list",
                                    headers={"Ocp-Apim-Subscription-Key": key})
    with urllib.request.build_opener(NoRedirect).open(request, timeout=30) as response:
        body = response.read(5_000_001)
    if len(body) > 5_000_000:
        raise ValueError("Azure voices response too large")
    targets = azure_targets(json.loads((REGISTRY_SOURCE / "voices.json").read_text(encoding="utf-8")))
    return build_registry(json.loads(body), targets, region)


def save_registry(region, registry):
    for path in (REGISTRY_SOURCE / "voices.azure.json", REGISTRY_LAYER / "voices.azure.json"):
        save_json(path, registry)
    # Không giữ changeset cũ sau khi đổi key/region/registry.
    save_json(STATE_PATH, {"region": region, "parameter": PARAMETER})
    print(f"PASS catalog Azure: {sum(not k.startswith('_') for k in registry)} ngôn ngữ.")


def configure(region):
    if not sys.stdin.isatty():
        raise ValueError("Chạy trực tiếp trong CloudShell để nhập key kín")
    key = getpass.getpass("Dán Key 1 Azure (không hiện), rồi Enter: ").strip()
    registry = fetch_registry(region, key)
    aws("ssm", "put-parameter", payload={
        "Name": PARAMETER, "Type": "SecureString", "Value": key, "Overwrite": True,
    })
    save_registry(region, registry)


def restore_azure():
    stack = current_stack()
    parameters = {p["ParameterKey"]: p.get("ParameterValue", "") for p in (stack or {}).get("Parameters", [])}
    if parameters.get("TtsProvider") != "azure" or parameters.get("TtsApiParameterName") != PARAMETER:
        raise ValueError("Stack chưa dùng Azure Speech với SSM của môi trường này.")
    region = parameters.get("AzureSpeechRegion", "")
    secret = aws("ssm", "get-parameter", payload={"Name": PARAMETER, "WithDecryption": True})
    save_registry(region, fetch_registry(region, secret["Parameter"]["Value"]))


def read_state():
    if not STATE_PATH.exists():
        raise ValueError("Chưa có cấu hình Azure; chạy configure trước")
    state = json.loads(STATE_PATH.read_text(encoding="utf-8"))
    if state.get("parameter") != PARAMETER or not re.fullmatch(r"[a-z][a-z0-9]{1,39}", state.get("region", "")):
        raise ValueError("Chạy configure trước")
    return state


def configure_translator(region):
    if not re.fullmatch(r"[a-z][a-z0-9]{1,39}", region):
        raise ValueError("Vùng Azure Translator không hợp lệ")
    if not sys.stdin.isatty():
        raise ValueError("Chạy trực tiếp trong CloudShell để nhập key kín")
    key = getpass.getpass("Dán key Azure Translator (không hiện), rồi Enter: ").strip()
    if not key:
        raise ValueError("Chưa nhập key")
    headers = {"Content-Type": "application/json", "Ocp-Apim-Subscription-Key": key}
    if region != "global":
        headers["Ocp-Apim-Subscription-Region"] = region
    request = urllib.request.Request(
        "https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&from=vi&to=en",
        data=json.dumps([{"Text": "Xin chào"}], ensure_ascii=False).encode(), headers=headers, method="POST")
    with urllib.request.build_opener(NoRedirect).open(request, timeout=20) as response:
        result = json.loads(response.read(100_001))
    try:
        translation = result[0]["translations"][0]["text"]
        if not isinstance(translation, str) or not translation.strip():
            raise ValueError
    except (KeyError, IndexError, TypeError, ValueError):
        raise ValueError("Azure Translator chưa trả bản dịch hợp lệ; chưa lưu key") from None
    aws("ssm", "put-parameter", payload={"Name": TRANSLATOR_PARAMETER, "Type": "SecureString",
                                          "Value": key, "Overwrite": True})
    save_json(TRANSLATOR_STATE, {"parameter": TRANSLATOR_PARAMETER, "region": region})
    print("PASS Azure Translator; key lưu riêng trong SSM. Chạy plan, xem changeset rồi apply.")


def configure_gemini():
    if not sys.stdin.isatty():
        raise ValueError("Chạy trực tiếp trong terminal CloudShell để nhập key kín")
    key = ",".join(parse_keys(getpass.getpass("Dán 1–5 key Gemini, cách nhau bằng dấu phẩy (không hiện): ")))
    aws("ssm", "put-parameter", payload={
        "Name": GEMINI_PARAMETER, "Type": "SecureString", "Value": key, "Overwrite": True,
    })
    print(f"PASS lưu key Gemini trong SSM tại {GEMINI_PARAMETER}. Chưa gọi Gemini.")


def translator_overrides():
    if not TRANSLATOR_STATE.exists():
        return {}
    state = json.loads(TRANSLATOR_STATE.read_text(encoding="utf-8"))
    if state.get("parameter") != TRANSLATOR_PARAMETER or not re.fullmatch(r"[a-z][a-z0-9]{1,39}", state.get("region", "")):
        raise ValueError("Chạy configure-translator lại trong CloudShell")
    return {"TranslatorApiParameterName": state["parameter"], "AzureTranslatorRegion": state["region"]}


def registry_matches(state):
    source = (REGISTRY_SOURCE / "voices.azure.json").read_bytes()
    if source != (REGISTRY_LAYER / "voices.azure.json").read_bytes():
        raise ValueError("Hai bản registry Azure không khớp; chạy configure lại")
    registry = json.loads(source)
    if registry.get("_region") != state["region"] or not all(lang in registry for lang in PREFERRED):
        raise ValueError("Registry chưa đúng vùng/đủ ngôn ngữ; chạy configure lại")
    return source


def show_changes(change_set, depth=0):
    for item in change_set.get("Changes", []):
        resource = item["ResourceChange"]
        action, kind = resource["Action"], resource["ResourceType"]
        replacement = resource.get("Replacement", "False")
        print("  " * depth + action, resource["LogicalResourceId"], kind, "replacement=" + replacement)
        protected = kind in {"AWS::CloudFormation::Stack", "AWS::S3::Bucket", "AWS::DynamoDB::Table", "AWS::CloudFront::Distribution"}
        if (depth == 0 or protected) and (action == "Remove" or replacement == "True"):
            raise ValueError("Changeset có xóa/thay tài nguyên: dừng để xem lại, chưa thực thi")
        if nested_id := resource.get("ChangeSetId"):
            show_changes(aws("cloudformation", "describe-change-set", "--change-set-name", nested_id), depth + 1)


def current_stack():
    try:
        return aws("cloudformation", "describe-stacks", payload={"StackName": STACK})["Stacks"][0]
    except AwsError as error:
        if error.code == "ValidationError" and "does not exist" in str(error):
            return None
        raise


def artifact_bucket(account):
    bucket = f"tts-artifact-{ENV}-{account}"
    try:
        aws("s3", "head-bucket", payload={"Bucket": bucket, "ExpectedBucketOwner": account})
    except AwsError as error:
        if error.code not in {"404", "NoSuchBucket", "NotFound"}:
            raise
        payload = {"Bucket": bucket}
        if AWS_REGION != "us-east-1":
            payload["CreateBucketConfiguration"] = {"LocationConstraint": AWS_REGION}
        aws("s3", "create-bucket", payload=payload)
    return bucket


def sync_token():
    config = aws("lambda", "get_function_configuration", payload={"FunctionName": f"tts-http-router-{ENV}"})
    value = config.get("Environment", {}).get("Variables", {}).get("DEMO_TOKEN", "")
    if not re.fullmatch("[a-f0-9]{48}", value):
        raise ValueError("Mã trên Lambda chưa hợp lệ. Giữ nguyên mã cục bộ.")
    with tempfile.NamedTemporaryFile(dir=STATE_DIR, delete=False) as tmp:
        tmp.write(value.encode("ascii"))
    os.replace(tmp.name, TOKEN_PATH)


def source_hash():
    digest = hashlib.sha256()
    for folder in ("backend", "deployment", "frontend/infra"):
        files = []
        for directory, subdirs, names in os.walk(ROOT / folder):
            # Chỉ bỏ cây local trong repo, kể cả khi thư mục cha của repo cũng tên local.
            subdirs[:] = [name for name in subdirs if name != "local"]
            files.extend(Path(directory) / name for name in names if name.endswith((".py", ".yaml", ".json", ".txt")))
        for path in sorted(files):
            if path.is_file():
                digest.update(str(path.relative_to(ROOT)).encode() + b"\0")
                digest.update(hashlib.sha256(path.read_bytes()).digest())
    return digest.hexdigest()


def demo_token():
    if not TOKEN_PATH.exists():
        TOKEN_PATH.touch(mode=0o600, exist_ok=False)
        TOKEN_PATH.write_text(secrets.token_hex(24), encoding="utf-8")
    TOKEN_PATH.chmod(0o600)
    value = TOKEN_PATH.read_text(encoding="utf-8").strip()
    if not re.fullmatch(r"[a-f0-9]{48}", value):
        raise ValueError("File mã demo chưa hợp lệ; nhờ chủ lab kiểm tra, không tự ghi đè")
    return value


def ocr_overrides(enabled=None, model=None, daily_calls=None, parameter=None):
    result = {}
    if enabled is not None:
        if enabled not in {"true", "false"}:
            raise ValueError("--gemini-ocr phải là true hoặc false")
        result["GeminiOcrEnabled"] = enabled
    if model is not None:
        if not re.fullmatch(r"gemini-[A-Za-z0-9._-]{1,60}", model):
            raise ValueError("Model Gemini OCR không hợp lệ")
        result["GeminiOcrModel"] = model
    if daily_calls is not None:
        if type(daily_calls) is not int or not 1 <= daily_calls <= 10000:
            raise ValueError("Hạn mức đọc ảnh/ngày phải từ 1 đến 10.000")
        result["OcrDailyCallLimit"] = str(daily_calls)
    if parameter is not None:
        if not re.fullmatch(r"/[A-Za-z0-9_./-]{1,200}", parameter):
            raise ValueError("Cần đường dẫn SSM của Gemini, không nhập API key vào lệnh plan")
        if SYDNEY_ACCOUNT and not parameter.startswith(PARAMETER_PREFIX):
            raise ValueError(f"SSM của Sydney cần nằm trong {PARAMETER_PREFIX}")
        result["GeminiApiParameterName"] = parameter
    return result


def install_linux(target, *packages):
    args = [sys.executable, "-m", "pip", "install", "--only-binary=:all:", "--no-compile", "--no-cache-dir",
            "--platform", "manylinux_2_28_x86_64", "--platform", "manylinux_2_27_x86_64",
            "--platform", "manylinux2014_x86_64", "--python-version", "3.12", "--implementation", "cp",
            "--abi", "cp312", "--target", str(target), *packages]
    if subprocess.run(args, capture_output=True).returncode:
        raise ValueError("Không cài được wheel Linux CPython 3.12 x86_64. Kiểm tra pip và mạng, chưa tạo changeset.")


def stage_runtime(stage, layer, bucket, prefix, files):
    runtime = stage / "runtime"
    install_linux(runtime, "-r", str(WORKER.parent / "scripts/voice_clone_requirements.txt"))
    install_linux(runtime, "--no-deps", "vieneu==3.8.4")
    archive = stage / "runtime.zip"
    runtime_bytes = 0
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as z:
        for path in sorted(runtime.rglob("*")):
            if not path.is_file():
                continue
            runtime_bytes += path.stat().st_size
            if re.search(r"\.so(?:\.|$)", path.name):
                with path.open("rb") as stream:
                    header = stream.read(20)
                if header[:6] != b"\x7fELF\x02\x01" or header[18:20] != b"\x3e\x00":
                    raise ValueError("Sai kiến trúc native VieNeu: " + path.name)
            info = zipfile.ZipInfo(path.relative_to(runtime).as_posix())
            info.compress_type = zipfile.ZIP_DEFLATED
            with z.open(info, "w") as dest, path.open("rb") as src:
                shutil.copyfileobj(src, dest)
    digest = hashlib.sha256()
    with archive.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    sha = digest.hexdigest()
    key = f"{prefix}/runtime/{sha}.zip"
    archive_bytes = archive.stat().st_size
    aws("s3", "cp", str(archive), f"s3://{bucket}/{key}", "--metadata", f"sha256={sha}",
        "--sse", "AES256", "--only-show-errors", parse_json=False)
    print(f"VieNeu runtime S3: {archive_bytes:,} byte nén, {runtime_bytes:,} byte giải nén, SHA-256 {sha}")
    python = layer / "python"
    python.mkdir(parents=True)
    (python / "tts_vieneu_runtime.py").write_text(f"DIGEST = {sha!r}\nFILES = {files!r}\n")


@contextmanager
def packaged_template(work, gemini_tts=False, voice_clone=None):
    with tempfile.TemporaryDirectory(prefix="tts-package-") as temporary:
        stage = Path(temporary)
        target = WORKER
        if gemini_tts:
            target = stage / "synthesize"
            shutil.copytree(WORKER, target, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
            install_linux(target, "--no-deps", "-r", str(WORKER / "requirements.txt"))
        roots = [target, REGISTRY_LAYER.parents[1]]
        if voice_clone:
            layer = stage / "voice_clone_layer"
            stage_runtime(stage, layer, *voice_clone)
            roots.append(layer)
        package_bytes = sum(f.stat().st_size for root in roots for f in root.rglob("*") if f.is_file())
        print(f"Worker và các layer Lambda: {package_bytes:,} / {250 * 1024**2:,} byte giải nén")
        if package_bytes > 250 * 1024**2:
            raise ValueError("Worker và các layer đạt giới hạn 250 MiB, chưa tạo changeset.")
        child = (ROOT / "backend/m2-trung-khang/infra/tts.yaml").read_text(encoding="utf-8")
        child = child.replace("CodeUri: ../synthesize", "CodeUri: " + json.dumps(str(target)))
        child = child.replace("CodeUri: ../voices", "CodeUri: " + json.dumps(str(ROOT / "backend/m2-trung-khang/voices")))
        if voice_clone:
            child = child.replace("ContentUri: ../voice_clone_layer", "ContentUri: " + json.dumps(str(layer)))
        else:
            # CloudFormation package uploads local content before evaluating conditions.
            child = re.sub(r"(?m)^        - !If \[VoiceCloneRequested, !Ref VoiceCloneLayer, !Ref AWS::NoValue\]\n", "", child)
            child = re.sub(r"(?m)^  VoiceCloneLayer:\n(?:    .*\n|\n)*", "", child)
            if "VoiceCloneLayer" in child or "../voice_clone_layer" in child:
                raise ValueError("Không tách được layer VieNeu khỏi template tạm.")
        (stage / "tts.yaml").write_text(child, encoding="utf-8")
        root = (ROOT / "deployment/template.yaml").read_text(encoding="utf-8")
        def location(match):
            path = (ROOT / "deployment" / match[1]).resolve()
            if path == ROOT / "backend/m2-trung-khang/infra/tts.yaml":
                path = stage / "tts.yaml"
            return "Location: " + json.dumps(str(path))
        root = re.sub(r"Location: ([^\n]+)", location, root)
        template = stage / "template.yaml"
        template.write_text(root, encoding="utf-8")
        yield template


def clone_model_ready(stack, prefix):
    bucket = next((item.get("OutputValue") for item in stack.get("Outputs", [])
                   if item.get("OutputKey") == "JobsBucketName"), None)
    if not bucket:
        raise ValueError("Chưa tìm thấy JobsBucketName; tạo stack cơ sở trước khi bật VieNeu")
    try:
        response = aws("s3", "get_object", payload={"Bucket": bucket, "Key": f"{prefix}/_READY.json"})
        with response["Body"] as stream:
            raw = stream.read(64 * 1024 + 1)
            if len(raw) > 64 * 1024:
                raise ValueError("Manifest lớn hơn giới hạn")
            ready = json.loads(raw)
    except AwsError as error:
        raise ValueError(f"Không đọc được {prefix}/_READY.json: AWS {error.code}.") from None
    except (ValueError, UnicodeError):
        raise ValueError("Manifest VieNeu không đọc được.") from None
    files = verify_manifest(ready, prefix)
    for item in files:
        try:
            obj = aws("s3", "head_object", payload={"Bucket": bucket, "Key": item["key"]})
        except AwsError as error:
            raise ValueError(f"Không đọc được {item['key']}: AWS {error.code}.") from None
        if obj["ContentLength"] != item["bytes"] or obj.get("Metadata", {}).get("sha256") != item["sha256"]:
            raise ValueError("Model S3 không khớp manifest: " + item["key"])
    return bucket, prefix, {f["key"]: f["sha256"] for f in files}


def check_clone_model():
    stack = current_stack()
    if not stack:
        raise ValueError("Chưa có stack để kiểm tra model VieNeu.")
    prefix = next((p.get("ParameterValue") for p in stack.get("Parameters", [])
                   if p["ParameterKey"] == "VoiceCloneModelPrefix"), None)
    if not prefix:
        raise ValueError("Stack chưa có tham số VoiceCloneModelPrefix.")
    _, prefix, files = clone_model_ready(stack, model_prefix(prefix))
    print(f"PASS {len(files)} tệp tại {prefix} khớp kích thước và metadata SHA-256 trong manifest.")


def plan(daily_char_limit=None, *, gemini_ocr=None, ocr_model=None, ocr_daily_calls=None, gemini_parameter=None,
         gemini_tts=None, tts_daily_calls=None, gemini_typo=None, typo_model=None, typo_timeout_seconds=None, gemini_model=None,
         gemini_translation=None, gemini_emotion=None, voice_clone=None, voice_clone_model_prefix=None,
         voice_clone_memory_mb=None, enable_aws_services=False, enable_live=False):
    if enable_aws_services and not SYDNEY_ACCOUNT:
        raise ValueError("Chỉ bật các dịch vụ AWS mới cho tài khoản Sydney qua TTS_SYDNEY_ACCOUNT")
    if enable_live and not SYDNEY_ACCOUNT:
        raise ValueError("Live trên AWS chỉ triển khai cho Sydney")
    ocr = ocr_overrides(gemini_ocr, ocr_model, ocr_daily_calls, gemini_parameter)
    if enable_live:
        relay = aws("cloudformation", "describe-stacks", "--stack-name", "tts-sydney-live")["Stacks"][0]
        outputs = {item["OutputKey"]: item["OutputValue"] for item in relay.get("Outputs", [])}
        if not relay["StackStatus"] in {"CREATE_COMPLETE", "UPDATE_COMPLETE"} or not all(
                outputs.get(key) for key in ("OriginId", "OriginDomain")):
            raise ValueError("Stack tts-sydney-live chưa có VPC Origin sẵn sàng")
        ocr.update(LiveOriginId=outputs["OriginId"], LiveOriginDomain=outputs["OriginDomain"])
    if gemini_translation is not None:
        ocr["GeminiTranslationEnabled"] = gemini_translation
    if gemini_emotion is not None:
        ocr["GeminiEmotionEnabled"] = gemini_emotion
    if gemini_typo is not None:
        if gemini_typo not in {"true", "false"}:
            raise ValueError("--gemini-typo phải là true hoặc false")
        ocr["GeminiTypoEnabled"] = gemini_typo
    if typo_model is not None:
        if not re.fullmatch(r"gemini-[A-Za-z0-9._-]{1,60}", typo_model):
            raise ValueError("Model Gemini dành cho chính tả không hợp lệ")
        ocr["GeminiTypoModel"] = typo_model
    if typo_timeout_seconds is not None:
        if type(typo_timeout_seconds) is not int or not 1 <= typo_timeout_seconds <= 14:
            raise ValueError("Timeout Gemini dành cho chính tả từ 1 đến 14 giây")
        ocr["GeminiTypoTimeoutSeconds"] = str(typo_timeout_seconds)
    if gemini_model is not None:
        if not re.fullmatch(r"gemini-[A-Za-z0-9._-]{1,60}", gemini_model):
            raise ValueError("Model Gemini không hợp lệ")
        ocr["GeminiModel"] = gemini_model
    if gemini_tts is not None:
        if gemini_tts not in {"true", "false"}:
            raise ValueError("--gemini-tts phải là true hoặc false")
        ocr["GeminiTtsEnabled"] = gemini_tts
        ocr["GeminiTtsModel"] = "gemini-3.8-flash-tts"
    if tts_daily_calls is not None:
        if type(tts_daily_calls) is not int or not 1 <= tts_daily_calls <= 10000:
            raise ValueError("Hạn mức Gemini TTS/ngày từ 1 đến 10.000")
        ocr["GeminiTtsDailyCallLimit"] = str(tts_daily_calls)
    if voice_clone is not None:
        if voice_clone not in {"true", "false"}:
            raise ValueError("--voice-clone phải là true hoặc false")
        ocr["VoiceCloneEnabled"] = voice_clone
    if voice_clone_model_prefix is not None:
        ocr["VoiceCloneModelPrefix"] = model_prefix(voice_clone_model_prefix)
    if voice_clone_memory_mb is not None:
        if type(voice_clone_memory_mb) is not int or not 2048 <= voice_clone_memory_mb <= 10240:
            raise ValueError("Bộ nhớ VieNeu cần từ 2048 đến 10240 MiB")
        ocr["VoiceCloneMemoryMb"] = str(voice_clone_memory_mb)
    if daily_char_limit is not None and (type(daily_char_limit) is not int or daily_char_limit < 1):
        raise ValueError("Hạn mức ký tự/ngày phải là số nguyên dương")
    state = read_state()
    registry = registry_matches(state)
    stack = current_stack()
    if stack and stack["StackStatus"] == "REVIEW_IN_PROGRESS":
        stack = None
    if stack and stack["StackStatus"] not in {"CREATE_COMPLETE", "UPDATE_COMPLETE", "UPDATE_ROLLBACK_COMPLETE"}:
        guide = "AWS-SYDNEY.md" if SYDNEY_ACCOUNT else "AZURE-SPEECH.md"
        raise ValueError(f"Stack {stack['StackStatus']}. Kiểm tra CloudFormation Events và xem docs/{guide}.")
    change_type = "UPDATE" if stack else "CREATE"
    previous = {p["ParameterKey"]: p.get("ParameterValue", "") for p in (stack or {}).get("Parameters", [])}
    clone_prefix = voice_clone_model_prefix or previous.get("VoiceCloneModelPrefix") or "voice-clone/vieneu-3.8.4"
    clone_enabled = voice_clone == "true" or (voice_clone is None and previous.get("VoiceCloneEnabled") == "true")
    clone_runtime = None
    if clone_enabled:
        if not stack:
            raise ValueError("Tạo stack cơ sở với VieNeu tắt, tải model vào JobsBucket rồi mới bật voice clone")
        clone_runtime = clone_model_ready(stack, model_prefix(clone_prefix))
    if gemini_ocr == "true" and not (gemini_parameter or previous.get("GeminiApiParameterName")):
        raise ValueError("Cần --gemini-parameter trỏ tới SSM chứa key trước khi bật đọc ảnh")
    if gemini_tts == "true" and not (gemini_parameter or previous.get("GeminiApiParameterName")):
        raise ValueError("Cần --gemini-parameter trỏ tới SSM chứa key trước khi bật Gemini TTS")
    if gemini_typo == "true" and not (gemini_parameter or previous.get("GeminiApiParameterName")):
        raise ValueError("Cần --gemini-parameter trỏ tới SSM chứa key trước khi bật sửa chính tả")
    if "true" in (gemini_translation, gemini_emotion) and not (gemini_parameter or previous.get("GeminiApiParameterName")):
        raise ValueError("Cần --gemini-parameter trỏ tới SSM chứa key Gemini trước khi bật dịch hoặc sắc thái")

    account = aws("sts", "get-caller-identity")["Account"]
    work = STATE_DIR / ("artifacts" if SYDNEY_ACCOUNT else "tts-sandbox")
    work.mkdir(exist_ok=True)
    packaged = work / "azure-packaged.yaml"
    bucket = artifact_bucket(account)
    package_gemini = gemini_tts == "true" or (gemini_tts is None and previous.get("GeminiTtsEnabled") == "true")
    revision = source_hash()
    with packaged_template(work, package_gemini, clone_runtime) as template:
        aws("cloudformation", "package", "--template-file", str(template),
            "--s3-bucket", bucket, "--s3-prefix", f"releases/{revision}", "--output-template-file", str(packaged), parse_json=False)
    overrides = {"TtsProvider": "azure", "AzureSpeechRegion": state["region"], "TtsApiParameterName": PARAMETER}
    if SYDNEY_ACCOUNT:
        overrides.update(Env=ENV, CreateExecutionRoles="true")
    if enable_aws_services:
        overrides["EnableAwsServices"] = "true"
    if "TTS_MEMBER_ACCESS" in os.environ:
        members = os.environ["TTS_MEMBER_ACCESS"]
        if members != "off":
            entries = members.split(";")
            if (not all(re.fullmatch(r"m[1-5]:(read|full):[0-9a-f]{64}", item) for item in entries)
                    or any(len({item.split(":")[i] for item in entries}) != len(entries) for i in (0, 2))):
                raise RuntimeError("TTS_MEMBER_ACCESS không hợp lệ hoặc có mã trùng.")
        overrides["MemberAccess"] = "" if members == "off" else members
    overrides.update(translator_overrides())
    overrides.update(ocr)
    if daily_char_limit is not None:
        overrides["DailyCharLimit"] = str(daily_char_limit)
    # UsePreviousValue giữ DemoToken/CORS/Env hiện có, không đọc hay in token.
    parameters = ([{"ParameterKey": p["ParameterKey"], "UsePreviousValue": True}
                   for p in stack.get("Parameters", []) if p["ParameterKey"] not in overrides] if stack else
                  [{"ParameterKey": "DemoToken", "ParameterValue": demo_token()}])
    parameters.extend({"ParameterKey": key, "ParameterValue": value} for key, value in overrides.items())
    state = {"region": state["region"], "parameter": PARAMETER}
    save_json(STATE_PATH, state)
    change_name = f"azure-switch-{time.time_ns()}"
    result = aws("cloudformation", "create-change-set", payload={
        "StackName": STACK, "ChangeSetName": change_name, "ChangeSetType": change_type,
        "TemplateBody": packaged.read_text(encoding="utf-8"), "Parameters": parameters,
        "Capabilities": ["CAPABILITY_IAM", "CAPABILITY_AUTO_EXPAND"],
        **({"IncludeNestedStacks": True} if SYDNEY_ACCOUNT else {}),
    })
    arn = result["Id"]
    try:
        aws("cloudformation", "wait", "change-set-create-complete", "--change-set-name", arn)
    except RuntimeError:
        failed = aws("cloudformation", "describe-change-set", "--change-set-name", arn)
        reason = failed.get("StatusReason", "").lower()
        if failed.get("Status") == "FAILED" and ("didn't contain changes" in reason or "no updates are to be performed" in reason):
            save_json(STATE_PATH, {**state, "sourceHash": revision})
            print("PASS không có thay đổi code/hạ tầng; không cần apply. Key SSM mới có hiệu lực sau tối đa 60 giây cache.")
            return
        raise
    changes = aws("cloudformation", "describe-change-set", "--change-set-name", arn)
    show_changes(changes)
    state.update(changeSet=arn, sourceHash=revision, registryHash=hashlib.sha256(registry).hexdigest(),
                 stackId=changes["StackId"], changeType=change_type)
    save_json(STATE_PATH, state)
    print("PASS tạo changeset. Chưa thực thi. Xem danh sách trên rồi chạy: python3 deployment/scripts/azure.py apply")


def apply():
    state = read_state()
    if not state.get("changeSet"):
        raise ValueError("Chạy plan và xem changeset trước khi apply")
    if hashlib.sha256(registry_matches(state)).hexdigest() != state.get("registryHash"):
        raise ValueError("Registry đã đổi sau plan; chạy plan lại")
    if source_hash() != state.get("sourceHash"):
        raise ValueError("Source đã đổi sau plan. Tạo changeset mới.")
    changes = aws("cloudformation", "describe-change-set", "--change-set-name", state["changeSet"])
    if changes.get("StackId") != state.get("stackId") or changes.get("ExecutionStatus") != "AVAILABLE":
        raise ValueError("Changeset không còn hợp lệ; chạy plan lại")
    show_changes(changes)
    aws("cloudformation", "execute-change-set", "--change-set-name", state["changeSet"])
    print(f"Đang chờ stack {STACK}…", flush=True)
    waiter = "stack-create-complete" if state.get("changeType") == "CREATE" else "stack-update-complete"
    aws("cloudformation", "wait", waiter, "--stack-name", STACK)
    print("PASS cập nhật stack.")
    status()


def status():
    region = read_state()["region"]
    for handler in ("synthesize", "voices", "submit"):
        name = f"tts-{handler}-{ENV}"
        config = aws("lambda", "get-function-configuration", "--function-name", name,
                     "--query", "{State:State,Update:LastUpdateStatus,Vars:Environment.Variables}")
        env = config.get("Vars", {})
        print(name, config.get("State"), config.get("Update"), env.get("TTS_PROVIDER"), env.get("AZURE_SPEECH_REGION"))
        if config.get("State") != "Active" or config.get("Update") != "Successful":
            raise ValueError("Lambda chưa sẵn sàng; kiểm tra trạng thái cập nhật")
        if env.get("TTS_PROVIDER") != "azure" or env.get("AZURE_SPEECH_REGION") != region:
            raise ValueError("Các Lambda chưa cùng cấu hình Azure")
    print("PASS ba Lambda dùng cùng provider và vùng. Còn cần thử tạo MP3 trên web.")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("action", choices=("sync-token", "configure", "restore-azure", "configure-translator", "configure-gemini",
                                            "check-vieneu-model", "plan", "apply", "status"))
    parser.add_argument("--region", default="eastasia", help="Vùng của resource Azure")
    parser.add_argument("--daily-char-limit", type=int, help="Chỉ dùng với plan; ghi đè quota TTS/ngày trong changeset, không tự apply")
    parser.add_argument("--enable-live", action="store_true", help="Chỉ dùng với plan Sydney để nối VPC Origin của Live")
    parser.add_argument("--enable-aws-services", action="store_true",
                        help="Chỉ dùng với plan Sydney; bật API Gateway, Polly và DynamoDB")
    parser.add_argument("--gemini-ocr", choices=("true", "false"), help="Chỉ dùng với plan; bật/tắt đọc ảnh qua backend")
    parser.add_argument("--ocr-model", help="Model Gemini dành riêng cho đọc ảnh")
    parser.add_argument("--ocr-daily-calls", type=int, help="Giới hạn lượt đọc trang/ngày, từ 1 đến 10.000")
    parser.add_argument("--gemini-parameter", help="Đường dẫn SSM chứa key Gemini đã lưu, không phải API key")
    parser.add_argument("--gemini-tts", choices=("true", "false"), help="Chỉ dùng với plan; bật/tắt Gemini tạo giọng")
    parser.add_argument("--gemini-typo", choices=("true", "false"), help="Chỉ dùng với plan; bật/tắt gợi ý sửa chính tả")
    parser.add_argument("--typo-model", help="Chỉ dùng với plan; model Gemini dành riêng cho sửa chính tả")
    parser.add_argument("--typo-timeout-seconds", type=int, help="Chỉ dùng với plan; thời gian gọi Gemini chính tả từ 1 đến 14 giây")
    parser.add_argument("--gemini-model", help="Model Gemini dùng chung cho dịch và nhận diện sắc thái")
    parser.add_argument("--gemini-translation", choices=("true", "false"), help="Chỉ dùng với plan; bật/tắt API dịch Gemini")
    parser.add_argument("--gemini-emotion", choices=("true", "false"), help="Chỉ dùng với plan; bật/tắt nhận diện sắc thái")
    parser.add_argument("--tts-daily-calls", type=int, help="Hạn mức request Gemini TTS/ngày, gồm từng đoạn và retry")
    parser.add_argument("--voice-clone", choices=("true", "false"), help="Bật/tắt VieNeu nhại giọng trong changeset; model phải có sẵn trong JobsBucket")
    parser.add_argument("--voice-clone-model-prefix", help="Prefix model riêng trong JobsBucket, không phải nội dung WAV")
    parser.add_argument("--voice-clone-memory-mb", type=int, help="Bộ nhớ worker VieNeu; mặc định 3008 MiB")
    args = parser.parse_args()
    if args.daily_char_limit is not None and args.action != "plan":
        parser.error("--daily-char-limit chỉ dùng với plan")
    if args.action != "plan" and (args.enable_aws_services or args.enable_live or any(value is not None for value in (
        args.gemini_ocr, args.ocr_model, args.ocr_daily_calls, args.gemini_parameter, args.gemini_tts, args.tts_daily_calls,
        args.gemini_typo, args.typo_model, args.typo_timeout_seconds, args.gemini_model,
        args.gemini_translation, args.gemini_emotion, args.voice_clone,
        args.voice_clone_model_prefix, args.voice_clone_memory_mb,
    ))):
        parser.error("Các tùy chọn tính năng chỉ dùng với plan")
    try:
        if SYDNEY_ACCOUNT:
            if not re.fullmatch(r"[0-9]{12}", SYDNEY_ACCOUNT):
                raise ValueError("TTS_SYDNEY_ACCOUNT cần là AWS Account ID gồm 12 chữ số")
            if aws("sts", "get-caller-identity")["Account"] != SYDNEY_ACCOUNT:
                raise ValueError("CloudShell chưa đăng nhập đúng tài khoản Sydney")
            STATE_DIR.mkdir(mode=0o700, exist_ok=True)
        if args.action == "sync-token":
            sync_token()
        elif args.action == "restore-azure":
            restore_azure()
        elif args.action == "configure":
            configure(args.region)
        elif args.action == "configure-translator":
            configure_translator(args.region)
        elif args.action == "configure-gemini":
            configure_gemini()
        elif args.action == "plan":
            plan(args.daily_char_limit, gemini_ocr=args.gemini_ocr, ocr_model=args.ocr_model,
                 ocr_daily_calls=args.ocr_daily_calls, gemini_parameter=args.gemini_parameter,
                 gemini_tts=args.gemini_tts, tts_daily_calls=args.tts_daily_calls,
                 gemini_typo=args.gemini_typo, typo_model=args.typo_model,
                 typo_timeout_seconds=args.typo_timeout_seconds, gemini_model=args.gemini_model,
                 gemini_translation=args.gemini_translation, gemini_emotion=args.gemini_emotion,
                 voice_clone=args.voice_clone, voice_clone_model_prefix=args.voice_clone_model_prefix,
                 voice_clone_memory_mb=args.voice_clone_memory_mb, enable_aws_services=args.enable_aws_services,
                 enable_live=args.enable_live)
        else:
            {"apply": apply, "status": status, "check-vieneu-model": check_clone_model}[args.action]()
    except urllib.error.HTTPError as error:
        print(f"FAIL Azure HTTP {error.code}; kiểm tra key/vùng/quyền.", file=sys.stderr)
        raise SystemExit(1)
    except Exception as error:

        message = str(error) if isinstance(error, (ValueError, RuntimeError)) else type(error).__name__
        print("FAIL:", message, file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
