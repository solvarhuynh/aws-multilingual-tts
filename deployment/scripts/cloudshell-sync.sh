#!/usr/bin/env bash
set -euo pipefail

url=https://github.com/solvarhuynh/aws-multilingual-tts.git
repo="$HOME/aws-multilingual-tts"
if [[ ! -e "$repo" ]]; then
  git clone --single-branch --branch main "$url" "$repo"
else
  cd "$repo"
  [[ -d .git && "$(git config --get remote.origin.url)" == "$url" ]] || {
    echo "Thư mục đã tồn tại nhưng không khớp repo HTTPS của nhóm. Giữ nguyên." >&2
    exit 1
  }
  [[ "$(git branch --show-current)" == main && -z "$(git status --porcelain)" ]] || {
    echo "Cần nhánh main sạch. Xem git status trước, đã giữ nguyên các chỉnh sửa." >&2
    exit 1
  }
  git fetch origin main
  git merge --ff-only FETCH_HEAD
fi
cd "$repo"
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || {
  echo "Nhánh local có commit riêng. Hãy đối chiếu origin/main trước khi triển khai." >&2
  exit 1
}
git log -1 --oneline
printf 'cd "%s"\n' "$repo"
