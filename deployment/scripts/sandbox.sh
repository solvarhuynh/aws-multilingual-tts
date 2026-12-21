#!/usr/bin/env bash
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
source "$ROOT/deployment/scripts/target.sh"

stack_output() {
  aws cloudformation describe-stacks --stack-name "$STACK" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}

step_web() {
  local domain distribution bucket invalidation
  domain=$(stack_output WebDomain)
  distribution=$(stack_output DistributionId)
  bucket=$(stack_output WebBucketName)
  for value in "$domain" "$distribution" "$bucket"; do
    [ -n "$value" ] && [ "$value" != None ] || { echo "FAIL stack chưa có đủ Outputs hosting"; exit 1; }
  done
  (
    npm --prefix "$ROOT/frontend/app" ci --no-audit --no-fund --ignore-scripts --cache "${TMPDIR:-/tmp}/tts-web-npm-$UID"
    cd "$ROOT/frontend/web"
    npm ci --no-audit --no-fund --cache "${TMPDIR:-/tmp}/tts-web-npm-$UID"
    VITE_API_BASE_URL="https://$domain" npm run build
    aws s3 sync dist "s3://$bucket" --exclude 'index.html' --exclude 'mobile/index.html' --only-show-errors
    aws s3 cp dist/mobile/index.html "s3://$bucket/mobile/index.html" --cache-control no-cache --only-show-errors
    aws s3 cp dist/index.html "s3://$bucket/index.html" --cache-control no-cache --only-show-errors
  )
  invalidation=$(aws cloudfront create-invalidation --distribution-id "$distribution" --paths '/*' \
    --query Invalidation.Id --output text)
  echo 'Đợi CloudFront cập nhật web...'
  aws cloudfront wait invalidation-completed --distribution-id "$distribution" --id "$invalidation"
  for page in index.html mobile/index.html; do
    curl -fsS --max-time 30 "https://$domain/$page" | cmp - "$ROOT/frontend/web/dist/$page" || {
      echo "FAIL CloudFront chưa trả đúng bản build $page" >&2
      exit 1
    }
  done
  echo "PASS web da len: https://$domain"
  echo "Chạy web và Expo Go cùng API AWS trên máy cá nhân:"
  echo "npm run dev -- --api-url https://$domain"
  echo "Lay ma truy cap bang: bash deployment/scripts/sandbox.sh ma"
}

step_http() {
  python3 "$ROOT/deployment/scripts/azure.py" sync-token
  DOMAIN=$(stack_output WebDomain) TOKEN=$(cat "$TOKEN_FILE") TTS_SMOKE_SKIP_AI="${TTS_SMOKE_SKIP_AI:-0}" \
    TTS_SMOKE_JOB="${2:-}" TTS_SMOKE_CHECK_AUDIO="${1:-0}" TTS_SMOKE_PROVIDER="${3:-}" python3 - <<'PY'
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

base, token = "https://" + os.environ["DOMAIN"], os.environ["TOKEN"]
correction_wait_seconds = 20
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None
opener = urllib.request.build_opener(NoRedirect)
failed = False
checks = [
    ("GET", "/", None, "", 200),
    ("GET", "/voices", None, "sai", 401),
    ("GET", "/voices", None, token, 200),
]
if os.environ["TTS_SMOKE_SKIP_AI"] != "1":
    for lang, sample in (("vi-VN", "Xin chàoo mọi người."), ("en-US", "Helllo everyone.")):
        checks.append(("POST", "/text/correct", {"text": sample, "lang": lang}, token, 200))
for method, path, body, access, expected in checks:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"X-Demo-Token": access} if access else {}
    if data:
        headers.update({"Content-Type": "application/json", "x-amz-content-sha256": hashlib.sha256(data).hexdigest()})
    request = urllib.request.Request(base + path, data=data, headers=headers, method=method)
    started = time.monotonic()
    details = []
    try:
        with opener.open(request, timeout=correction_wait_seconds if path == "/text/correct" else 30) as response:
            status = response.status
            if path != "/" and (int(response.headers.get("Age", 0)) > 0 or "Hit" in response.headers.get("X-Cache", "")):
                status = "CACHED_API"
            if path == "/text/correct" and status == 200:
                result = json.load(response)
                expected_text = {"vi-VN": "Xin chào mọi người.", "en-US": "Hello everyone."}
                if result.get("status") == "skipped":
                    status = "GEMINI_SKIPPED"
                    reason = result.get("reason")
                    if isinstance(reason, str) and re.fullmatch(r"(?:GEMINI|FEATURE|UNSUPPORTED)_[A-Z_]{1,36}", reason):
                        details.append("reason=" + reason)
                elif (result.get("status") != "checked" or result.get("hasTypos") is not True
                      or result.get("originalText") != body["text"] or result.get("language") != body["lang"]
                      or not isinstance(result.get("changes"), list) or not result["changes"]
                      or result.get("correctedText") != expected_text[body["lang"]]):
                    status = "CORRECTION_MISMATCH"
    except urllib.error.HTTPError as error:
        status = error.code
        error.close()
    except (ValueError, AttributeError):
        status = "INVALID_RESPONSE"
    except TimeoutError:
        status = "CLIENT_TIMEOUT"
    except OSError:
        status = "NETWORK_ERROR"
    elapsed = time.monotonic() - started
    if path == "/text/correct":
        if status == 200 and elapsed >= correction_wait_seconds:
            status = "CLIENT_TIMEOUT"
        details.append(f"durationMs={round(elapsed * 1000)}")
    ok = status == expected
    failed = failed or not ok
    print("PASS" if ok else "FAIL", method, path, (body or {}).get("lang", ""), status, "expected=" + str(expected), *details)

if not failed and os.environ["TTS_SMOKE_CHECK_AUDIO"] == "1":
    step = "/history"
    try:
        if os.environ["TTS_SMOKE_JOB"]:
            job = {"jobId": os.environ["TTS_SMOKE_JOB"]}
        else:
            request = urllib.request.Request(base + "/history?limit=20", headers={"X-Demo-Token": token})
            with opener.open(request, timeout=30) as response:
                items = json.load(response)["items"]
            job = next((item for item in items if item.get("status") == "DONE"), None)
        if job is None:
            print("SKIP chưa có bản thu hoàn tất để kiểm tra MP3.")
        else:
            step = "/jobs/{id}"
            job_id = urllib.parse.quote(job["jobId"], safe="")
            request = urllib.request.Request(base + "/jobs/" + job_id, headers={"X-Demo-Token": token})
            with opener.open(request, timeout=30) as response:
                item = json.load(response)
            provider = os.environ["TTS_SMOKE_PROVIDER"]
            if provider and (item.get("status") != "DONE" or item.get("provider") != provider or
                             item.get("engine") != "vieneu-3.8.4-onnx-int8"):
                raise ValueError("Job chưa DONE hoặc không dùng engine VieNeu")
            if provider:
                print("PASS", step, "DONE", item["provider"], item["engine"])
            url = item.get("audioUrl")
            step = "MP3 Range"
            if not isinstance(url, str) or urllib.parse.urlsplit(url).scheme != "https":
                raise ValueError("Missing HTTPS audio URL")
            request = urllib.request.Request(url, headers={"Range": "bytes=0-1"})
            with opener.open(request, timeout=30) as response:
                starts_at_zero = response.headers.get("Content-Range", "").startswith("bytes 0-1/")
                magic = response.read(2)
                mp3 = magic == b"ID" or len(magic) == 2 and magic[0] == 0xFF and magic[1] & 0xE0 == 0xE0
                failed = response.status != 206 or not starts_at_zero or not mp3
                print("FAIL" if failed else "PASS", step, "HTTP", response.status)
    except urllib.error.HTTPError as error:
        print("FAIL", step, "HTTP", error.code)
        error.close()
        failed = True
    except (ValueError, KeyError, TypeError, urllib.error.URLError, TimeoutError, OSError) as error:
        print("FAIL", step, type(error).__name__)
        failed = True
sys.exit(1 if failed else 0)
PY
}

case "${1:-}" in
  deploy)
    echo "Tạo changeset Azure; xem kết quả rồi chạy python3 deployment/scripts/azure.py apply."
    python3 "$ROOT/deployment/scripts/azure.py" plan ;;
  nhap-key) python3 "$ROOT/deployment/scripts/azure.py" configure --region "${2:-eastasia}" ;;
  web) step_web ;;
  e2e-cf) step_http ;;
  e2e-typo) TTS_SMOKE_SKIP_AI=0 step_http ;;
  audio) TTS_SMOKE_SKIP_AI=1 step_http 1 "${2:-}" ;;
  e2e-vieneu)
    [[ -n ${2:-} ]] || { echo 'Cần jobId VieNeu đã tạo từ web.' >&2; exit 2; }
    TTS_SMOKE_SKIP_AI=1 step_http 1 "$2" vieneu ;;
  ma)
    python3 "$ROOT/deployment/scripts/azure.py" sync-token
    cat "$TOKEN_FILE"
    echo ;;
  *)
    echo "Cách dùng: bash deployment/scripts/sandbox.sh <deploy|nhap-key [azure-region]|web|e2e-cf|e2e-typo|audio [jobId]|e2e-vieneu jobId|ma>"
    echo "Azure: configure → plan → review → apply → web. deploy chỉ tạo plan, không tự áp dụng."
    exit 1 ;;
esac
