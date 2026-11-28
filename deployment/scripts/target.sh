export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1 AWS_PAGER=""
STACK=tts-dev
DEPLOY_ENV=dev
STATE_DIR=$HOME

if [[ -n ${TTS_SYDNEY_ACCOUNT:-} ]]; then
  [[ $TTS_SYDNEY_ACCOUNT =~ ^[0-9]{12}$ ]] || {
    echo 'FAIL TTS_SYDNEY_ACCOUNT cần là AWS Account ID gồm 12 chữ số.' >&2
    exit 1
  }
  export AWS_REGION=ap-southeast-2 AWS_DEFAULT_REGION=ap-southeast-2
  ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
  [[ $ACCOUNT == "$TTS_SYDNEY_ACCOUNT" ]] || {
    echo 'FAIL CloudShell chưa đăng nhập đúng tài khoản Sydney.' >&2
    exit 1
  }
  STACK=tts-sydney
  DEPLOY_ENV=sydney
  STATE_DIR="$HOME/.tts-sydney-$ACCOUNT"
fi
STATE_FILE="$STATE_DIR/.tts-azure.json"
TOKEN_FILE="$STATE_DIR/.tts-demo-token"
