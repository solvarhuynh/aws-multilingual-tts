#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
MODE=prepare
AZURE_REGION=""
DAILY_CHAR_LIMIT=""
TRANSLATOR_REGION=""
WITH_GEMINI=false
WITH_AWS_SERVICES=false

usage() {
  cat <<'EOF'
CloudShell, từ gốc repo:
  bash deployment/scripts/demo.sh [--azure-region eastasia] [--daily-char-limit N]
  bash deployment/scripts/demo.sh --translator-region eastasia --with-gemini
  bash deployment/scripts/demo.sh --with-aws-services
  bash deployment/scripts/demo.sh --check

prepare: cấu hình Azure khi cần, tạo/review changeset, deploy, upload web và smoke HTTP.
--check: chỉ kiểm stack/API và in URL; không deploy hay upload.
Đặt TTS_SYDNEY_ACCOUNT bằng Account ID để triển khai vào tài khoản cá nhân ở Sydney.
EOF
}

while (($#)); do
  case "$1" in
    --check) MODE=check; shift ;;
    --azure-region)
      [[ $# -ge 2 ]] || { usage; exit 2; }
      AZURE_REGION=$2; shift 2 ;;
    --daily-char-limit)
      [[ $# -ge 2 ]] || { usage; exit 2; }
      DAILY_CHAR_LIMIT=$2; shift 2 ;;
    --translator-region)
      [[ $# -ge 2 ]] || { usage; exit 2; }
      TRANSLATOR_REGION=$2; shift 2 ;;
    --with-gemini) WITH_GEMINI=true; shift ;;
    --with-aws-services) WITH_AWS_SERVICES=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage; exit 2 ;;
  esac
done

if [[ $MODE == check && ( -n $AZURE_REGION || -n $DAILY_CHAR_LIMIT || -n $TRANSLATOR_REGION || $WITH_GEMINI == true || $WITH_AWS_SERVICES == true ) ]]; then
  echo 'FAIL --check không nhận tham số thay đổi stack.' >&2
  exit 2
fi
if [[ $WITH_AWS_SERVICES == true && -z ${TTS_SYDNEY_ACCOUNT:-} ]]; then
  echo 'FAIL --with-aws-services yêu cầu TTS_SYDNEY_ACCOUNT.' >&2
  exit 2
fi
if [[ -n $DAILY_CHAR_LIMIT && ! $DAILY_CHAR_LIMIT =~ ^[1-9][0-9]*$ ]]; then
  echo 'FAIL --daily-char-limit cần số nguyên dương.' >&2
  exit 2
fi
REQUIRED_COMMANDS=(aws python3)
[[ $MODE == check ]] || REQUIRED_COMMANDS+=(npm)
for command in "${REQUIRED_COMMANDS[@]}"; do
  command -v "$command" >/dev/null || { echo "FAIL thiếu $command trong CloudShell." >&2; exit 1; }
done
source "$ROOT/deployment/scripts/target.sh"

cd "$ROOT"
[[ -f deployment/template.yaml && -f backend/m5-trung-nghia/submit/translation.py ]] || {
  echo 'FAIL thư mục deploy thiếu template hoặc backend.' >&2
  exit 1
}

ACCOUNT=${ACCOUNT:-$(aws sts get-caller-identity --query Account --output text)}
echo "AWS account: $ACCOUNT | region: $AWS_REGION | stack: $STACK"

if [[ $MODE == prepare ]]; then
  python3 -c 'import boto3' >/dev/null 2>&1 || {
    echo 'FAIL thiếu boto3 trong Python của CloudShell.' >&2
    exit 1
  }
  node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || major === 22 && minor >= 13 ? 0 : 1)' || {
    echo 'FAIL cần Node.js 22.13+ để build web.' >&2
    exit 1
  }
  SAVED_REGION=""
  if [[ -f $STATE_FILE ]]; then
    SAVED_REGION=$(python3 - "$STATE_FILE" <<'PY'
import json
import sys
try:
    print(json.load(open(sys.argv[1], encoding="utf-8")).get("region", ""))
except (OSError, ValueError):
    print("")
PY
)
  fi
  if [[ -z $SAVED_REGION || ( -n $AZURE_REGION && $AZURE_REGION != "$SAVED_REGION" ) ]]; then
    echo "Cấu hình Azure Speech; nhập Azure Key 1 khi terminal hỏi."
    python3 deployment/scripts/azure.py configure --region "${AZURE_REGION:-eastasia}"
  else
    echo "Dùng lại cấu hình Azure Speech: $SAVED_REGION"
  fi

  PLAN_ARGS=(plan)
  [[ $WITH_AWS_SERVICES != true ]] || PLAN_ARGS+=(--enable-aws-services)
  [[ -z $DAILY_CHAR_LIMIT ]] || PLAN_ARGS+=(--daily-char-limit "$DAILY_CHAR_LIMIT")
  if [[ -n $TRANSLATOR_REGION ]]; then
    python3 deployment/scripts/azure.py configure-translator --region "$TRANSLATOR_REGION"
  fi
  if [[ $WITH_GEMINI == true ]]; then
    python3 deployment/scripts/azure.py configure-gemini
    PLAN_ARGS+=(--gemini-parameter "/tts/$DEPLOY_ENV/gemini" --gemini-tts true --gemini-ocr true
               --gemini-typo true --gemini-emotion true --gemini-translation true)
  fi
  python3 deployment/scripts/azure.py "${PLAN_ARGS[@]}"

  if python3 - "$STATE_FILE" <<'PY'
import json
import sys
with open(sys.argv[1], encoding="utf-8") as state_file:
    state = json.load(state_file)
raise SystemExit(0 if state.get("changeSet") else 1)
PY
  then
    echo 'Xem changeset vừa in và các nested stack trong CloudFormation trước khi áp dụng.'
    read -r -p 'Nếu thay đổi đúng, gõ APPLY để tiếp tục: ' confirmation
    [[ $confirmation == APPLY ]] || { echo 'Đã dừng; changeset chưa được áp dụng.'; exit 1; }
    python3 deployment/scripts/azure.py apply
  else
    echo 'Không có changeset mới; giữ nguyên stack hiện tại.'
    python3 deployment/scripts/azure.py status
  fi

  bash deployment/scripts/sandbox.sh web
fi

[[ -s $TOKEN_FILE ]] || {
  echo 'FAIL thiếu mã demo của stack để kiểm tra HTTP và đăng nhập web.' >&2
  exit 1
}
TTS_SMOKE_SKIP_AI=1 bash deployment/scripts/sandbox.sh e2e-cf

DOMAIN=$(aws cloudformation describe-stacks --stack-name "$STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='WebDomain'].OutputValue" --output text)
[[ -n $DOMAIN && $DOMAIN != None ]] || { echo 'FAIL stack chưa có WebDomain.' >&2; exit 1; }
echo "Web demo: https://$DOMAIN"
echo 'Mã demo: chạy riêng bash deployment/scripts/sandbox.sh ma rồi nhập tại Cài đặt trên web.'
echo 'Trên web: thử sửa typo → chọn bản gốc/bản sửa → tạo MP3; dịch tài liệu → duyệt bản dịch → tạo MP3; xem Stats/Lịch sử.'
echo 'Gemini chỉ hoạt động nếu key SSM và hai feature flags đã được bật riêng trong stack.'
aws lambda get-function-configuration --function-name "tts-submit-$DEPLOY_ENV" \
  --query 'Environment.Variables.{Typo:GEMINI_TYPO_ENABLED,Translation:GEMINI_TRANSLATION_ENABLED,Model:GEMINI_MODEL}' \
  --output table
