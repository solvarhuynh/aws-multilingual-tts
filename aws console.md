# Lệnh cập nhật bản mới trên AWS CloudShell

Hướng dẫn dành cho stack `tts-sydney`, tài khoản `651095937291`, vùng `ap-southeast-2`. Mở AWS Console → Sydney → CloudShell, rồi chạy lần lượt từng block dưới đây. Nếu một lệnh báo lỗi, xử lý lỗi trước khi chuyển sang block tiếp theo.

Bản cập nhật gồm sửa nghe thử Azure/Gemini, điều khiển và thông báo lỗi Audio Truyện, cùng khả năng đọc phản hồi Gemini nhận diện cảm xúc ở backend. Cần cập nhật cả backend và web để nhận đủ các sửa đổi. Các lệnh dùng lại key, mã demo và tính năng của stack đang hoạt động; không cần nhập lại key.

## 1. Lấy source mới từ main

Tạo một thư mục triển khai riêng trong `/tmp` để không đụng vào thư mục source cũ. Thư mục này dùng chung cho cả backend và web trong lần cập nhật.

```bash
TTS_SOURCE=$(mktemp -d /tmp/tts-sydney-update.XXXXXX)
git clone --depth 1 --single-branch --branch main \
  https://github.com/solvarhuynh/aws-multilingual-tts.git "$TTS_SOURCE"
cd "$TTS_SOURCE"
git log -1 --oneline
printf 'Thu muc trien khai: %s\n' "$PWD"
```

Giữ lại đường dẫn vừa in. Nếu CloudShell ngắt phiên, vào lại đúng thư mục đó rồi chạy lại mục 2 để nạp tài khoản/vùng trước khi tiếp tục. Nếu thư mục `/tmp` không còn, thực hiện lại từ mục 1 và lập Change Set mới. Không clone source mới hoặc đổi catalog giữa bước lập Change Set và áp dụng.

## 2. Kiểm tra tài khoản, vùng và stack

```bash
export TTS_SYDNEY_ACCOUNT=651095937291
export AWS_REGION=ap-southeast-2 AWS_DEFAULT_REGION=ap-southeast-2 AWS_PAGER=""
aws sts get-caller-identity --query Account --output text
source deployment/scripts/target.sh
aws cloudformation describe-stacks --stack-name tts-sydney \
  --query 'Stacks[0].StackStatus' --output text
```

Account phải là `651095937291`. Lệnh `target.sh` đối chiếu account và dừng nếu đăng nhập sai. Chỉ tiếp tục khi stack ở `CREATE_COMPLETE`, `UPDATE_COMPLETE` hoặc `UPDATE_ROLLBACK_COMPLETE`; nếu đang cập nhật, chờ hoàn tất và kiểm tra lại.

## 3. Kiểm tra công cụ

```bash
python3 -c 'import boto3; print("boto3: OK")'
node --version
npm --version
```

Cần Node.js từ 22.13. Nếu CloudShell đang dùng Node cũ, chạy block sau; bỏ qua khi đã đủ phiên bản:

```bash
sudo dnf install -y nodejs22 nodejs22-npm
sudo alternatives --set node /usr/bin/node-22
node --version
npm --version
```

## 4. Xem cấu hình hiện hữu

Lệnh chỉ in các tham số cấu hình được chọn, không in key hoặc DemoToken.

```bash
aws cloudformation describe-stacks --stack-name tts-sydney \
  --query "Stacks[0].Parameters[?ParameterKey=='EnableAwsServices' || ParameterKey=='TtsProvider' || ParameterKey=='AzureSpeechRegion' || ParameterKey=='TranslatorApiParameterName' || ParameterKey=='AzureTranslatorRegion' || ParameterKey=='GeminiApiParameterName' || ParameterKey=='GeminiTypoEnabled' || ParameterKey=='GeminiTranslationEnabled' || ParameterKey=='GeminiEmotionEnabled' || ParameterKey=='GeminiOcrEnabled' || ParameterKey=='GeminiTtsEnabled' || ParameterKey=='VoiceCloneEnabled' || ParameterKey=='GeminiModel' || ParameterKey=='GeminiOcrModel' || ParameterKey=='GeminiTtsModel'].[ParameterKey,ParameterValue]" \
  --output table
```

Không cần bật lại các tính năng đang bật. Lệnh plan ở mục 6 không truyền cờ thay đổi model, quota hoặc tính năng; vì vậy giá trị hiện hữu được dùng lại, bao gồm VieNeu nếu đang bật.

## 5. Khôi phục mã demo và catalog Azure

```bash
unset TTS_MEMBER_ACCESS
python3 deployment/scripts/azure.py sync-token
python3 deployment/scripts/azure.py restore-azure
```

`sync-token` lưu lại mã đang dùng từ Lambda vào tệp riêng trong CloudShell, không in mã. `restore-azure` dùng key Speech hiện có trong SSM để lấy catalog giọng theo đúng vùng Azure; lệnh không ghi đè key và không tạo âm thanh. Vùng Azure độc lập với vùng AWS Sydney. Biến override quyền thành viên được bỏ để giữ quyền đang có trên stack.

Nếu phiên CloudShell từng cấu hình Translator, xem lại trạng thái công khai sau:

```bash
if [[ -f "$STATE_DIR/.tts-translator.json" ]]; then
  python3 -m json.tool "$STATE_DIR/.tts-translator.json"
else
  echo 'Khong co override Translator cuc bo; se giu cau hinh tren stack.'
fi
```

Đối chiếu `parameter` và `region` với `TranslatorApiParameterName` và `AzureTranslatorRegion` ở mục 4. Nếu khớp hoặc không có tệp thì tiếp tục. Nếu không khớp và muốn giữ cấu hình trên stack, chuyển tệp trạng thái cũ sang tên khác bằng block dưới đây. Tệp chỉ chứa tên tham số/vùng, không chứa key; `mv -i` hỏi trước khi ghi đè bản lưu cũ.

```bash
mv -i -- "$STATE_DIR/.tts-translator.json" "$STATE_DIR/.tts-translator.json.before-update"
```

Không cần chạy `configure`, `configure-translator` hoặc `configure-gemini` cho lần cập nhật này nếu các dịch vụ hiện tại vẫn hoạt động.

## 6. Lập Change Set cho backend

Chọn thời điểm không có job đang xử lý, rồi chạy:

```bash
python3 deployment/scripts/azure.py plan
```

Lệnh đóng gói source mới, tải dependency cần thiết và tạo Change Set; chưa thực thi cập nhật stack. Khi VieNeu đang bật, quá trình vẫn kiểm model và đóng gói runtime tương ứng. Không thêm `--voice-clone false`, không đổi model Gemini và không chạy lại các lệnh plan khác trước khi apply.

Trong AWS Console, mở CloudFormation → `tts-sydney` → Change sets và xem Change Set vừa tạo, gồm các nested stack. Kiểm tra bucket Jobs/Audio/Web, bảng DynamoDB và CloudFront distribution hiện hữu không bị xóa hoặc thay thế. Phiên bản Lambda Layer mới có thể được tạo khi code/dependency đổi. Tham khảo thêm [quy trình review hạ tầng](docs/AWS-SYDNEY.md#cập-nhật-backend-trước).

Nếu báo `PASS không có thay đổi code/hạ tầng; không cần apply`, bỏ qua mục 7 và chuyển sang mục 8.

## 7. Áp dụng backend

Chỉ chạy block này sau khi đã duyệt Change Set. Lệnh thực thi ngay, không hỏi nhập thêm `APPLY`.

```bash
python3 deployment/scripts/azure.py apply
python3 deployment/scripts/azure.py status
```

Đợi stack cập nhật thành công rồi mới upload web. Không đổi thư mục hoặc sửa source giữa `plan` và `apply`. Nếu stack báo rollback hoặc lệnh thất bại, xem CloudFormation Events trước khi tiếp tục.

## 8. Build và cập nhật web trên CloudFront

Chạy trong cùng thư mục source đã dùng cho backend:

```bash
bash deployment/scripts/sandbox.sh web
```

Lệnh tự cài dependency, build cả desktop web và mobile web, upload S3, tạo invalidation, đợi CloudFront hoàn tất và đối chiếu HTML với bản build. Không cần chạy `npm run build` riêng. Các mẫu MP3 đã xuất bản trong bucket web được giữ.

Nếu backend đã cập nhật thành công nhưng build/upload web lỗi, xử lý lỗi Node/dung lượng rồi chạy lại riêng block này từ đúng thư mục triển khai.

## 9. Kiểm tra sau cập nhật

```bash
TTS_SMOKE_SKIP_AI=1 bash deployment/scripts/sandbox.sh e2e-cf
aws cloudformation describe-stacks --stack-name tts-sydney \
  --query "Stacks[0].Outputs[?OutputKey=='WebDomain' || OutputKey=='DistributionId'].[OutputKey,OutputValue]" \
  --output table
```

Phép kiểm HTTP trên không gọi Gemini hoặc tạo bản thu mới. Mở domain vừa in, tải lại trang bằng `Ctrl+Shift+R`, rồi kiểm tra:

1. Azure: nghe thử Hoài My, Nam Minh và các giọng từng bị lỗi.
2. Gemini: nghe thử Kore hoặc Puck. Mẫu chính thức dùng tiếng Anh dù ngôn ngữ tạo bản thu đang chọn là tiếng Việt.
3. Polly: nghe lại các giọng đã có mẫu.
4. Audio Truyện: kiểm tra công tắc đọc bản dịch, danh sách lần tạo trước, khung tiến độ và nội dung thông báo lỗi cảm xúc.

Mẫu Azure/Gemini chính thức được tải trực tiếp từ Microsoft/Google, không đóng gói WAV vào Lambda hoặc bản build. Mỗi lượt phát tối đa khoảng 8 giây theo thời gian audio; không tạo job hay dùng key TTS. Một số giọng Azure ngoài danh sách mẫu công khai vẫn cần clip riêng đã xuất bản trên CloudFront. Việc phát mẫu không chứng minh API tổng hợp của từng nhà cung cấp đã được nghiệm thu lại.

Lỗi cảm xúc của một lần tạo cũ vẫn được giữ trong lịch sử. Muốn xác minh bản sửa backend cần tạo một lần mới với giọng hỗ trợ cảm xúc và chọn chế độ tự nhận diện; thao tác này gọi Gemini và TTS, có thể dùng quota/phát sinh phí. Nếu chỉ cần tạo audio mà không cần nhận diện, chọn sắc thái Tự nhiên hoặc sắc thái cụ thể.

Kiểm chính tả Việt/Anh là bước tùy chọn, có gọi Gemini và dùng quota:

```bash
bash deployment/scripts/sandbox.sh e2e-typo
```

## 10. Xem lỗi khi cần

```bash
aws cloudformation describe-stack-events --stack-name tts-sydney \
  --max-items 15 --query 'StackEvents[].[Timestamp,LogicalResourceId,ResourceStatus,ResourceStatusReason]' \
  --output table
aws logs tail /aws/lambda/tts-synthesize-sydney --since 10m --format short
aws logs tail /aws/lambda/tts-submit-sydney --since 10m --format short
```

Nếu root stack chỉ báo nested stack thất bại, mở nested stack đó trong CloudFormation để xem sự kiện của resource bị lỗi. Không gửi API key, mã demo hoặc URL phát có chữ ký khi chia sẻ log/ảnh. Hướng dẫn triển khai tổng quát và xử lý sự cố khác nằm tại [AWS Sydney](docs/AWS-SYDNEY.md).
