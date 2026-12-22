#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
: "${TTS_SYDNEY_ACCOUNT:?Cần TTS_SYDNEY_ACCOUNT}"
source deployment/scripts/target.sh
subnet=${1:?Cần subnet Sydney có đường ra HTTPS}
live_stack=tts-sydney-live
artifact_bucket="tts-artifact-sydney-$ACCOUNT"
python=${TTS_PYTHON:-python3}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

stack_config=$(aws cloudformation describe-stacks --stack-name "$STACK" --output text --query "Stacks[0].[
  Parameters[?ParameterKey=='GeminiTtsEnabled'].ParameterValue | [0],
  Outputs[?OutputKey=='WebDomain'].OutputValue | [0],
  Outputs[?OutputKey=='HttpApiEndpoint'].OutputValue | [0],
  Parameters[?ParameterKey=='GeminiApiParameterName'].ParameterValue | [0]
]")
IFS=$'\t' read -r enabled web_domain http_api gemini_parameter <<< "$stack_config"
[[ $enabled == true ]] || { echo 'Cần bật Gemini TTS trên tts-sydney.' >&2; exit 1; }
for value in "$web_domain" "$http_api" "$gemini_parameter"; do
  [[ -n $value && $value != None ]] || { echo 'Thiếu WebDomain, HttpApiEndpoint hoặc GeminiApiParameterName trên tts-sydney.' >&2; exit 1; }
done
vpc=$(aws ec2 describe-subnets --subnet-ids "$subnet" --query 'Subnets[0].VpcId' --output text)
prefix=$(aws ec2 describe-managed-prefix-lists --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing \
  --query 'PrefixLists[0].PrefixListId' --output text)

service_group=$(aws ec2 describe-security-groups --filters Name=vpc-id,Values="$vpc" \
  Name=group-name,Values=CloudFront-VPCOrigins-Service-SG --query 'SecurityGroups[0].GroupId' --output text)
if [[ $service_group == None ]]; then service_group=""; fi

mkdir -p "$work/source/deployment/local/runtime" "$work/source/deployment/live"
cp deployment/local/runtime/{live,live_speech,websocket}.py "$work/source/deployment/local/runtime/"
cp deployment/live/server.py "$work/source/deployment/live/"
cp deployment/live/requirements.txt "$work/source/"
"$python" -m pip download --only-binary=:all: --platform manylinux2014_aarch64 \
  --implementation cp --python-version 3.12 --abi cp312 --dest "$work/source/wheels" -r deployment/live/requirements.txt
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$work/live.tar.gz" -C "$work/source" .
fingerprint=$("$python" -c 'import hashlib, sys
with open(sys.argv[1], "rb") as archive:
    print(hashlib.sha256(archive.read()).hexdigest())' "$work/live.tar.gz")
release="live/releases/$fingerprint.tar.gz"
aws s3 cp "$work/live.tar.gz" "s3://$artifact_bucket/$release" --only-show-errors
aws cloudformation deploy --stack-name "$live_stack" --template-file deployment/live/template.yaml \
  --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset \
  --parameter-overrides SubnetId="$subnet" VpcId="$vpc" CloudFrontPrefixList="$prefix" \
    CloudFrontServiceGroup="$service_group" ArtifactBucket="$artifact_bucket" ArtifactKey="$release" WebDomain="$web_domain" HttpApi="$http_api" \
    GeminiParameter="$gemini_parameter" LiveDailyMinutes="${TTS_LIVE_DAILY_MINUTES:-20}"
aws cloudformation describe-stacks --stack-name "$live_stack" \
  --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output table
