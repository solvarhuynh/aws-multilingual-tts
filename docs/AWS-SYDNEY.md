# Triển khai và nghiệm thu AWS Sydney

Stack `tts-sydney` dùng API Gateway, Amazon Polly và DynamoDB để đáp ứng luồng theo đề bài. Lần nghiệm thu ngày 20/12/2026 ghi nhận bản thu Polly phát được qua CloudFront và một job `DONE` đã được đối chiếu với DynamoDB. Lặp lại nghiệm thu khi triển khai phiên bản mới. [Kết quả nghiệm thu đã ghi nhận](#cập-nhật-đã-kiểm-ngày-20122026) · [Dữ liệu chi phí AWS](cost-report/aws-cost-report.json) · [Các bước nghiệm thu](#4-nghiệm-thu-và-chia-việc)

## 1. Luồng chạy và các phần đã đổi

```text
Web hoặc app → CloudFront → API Gateway HTTP API → Lambda router
                                       ├─ Tạo job → DynamoDB → Lambda worker → Polly → S3 MP3
                                       └─ Đọc job và lịch sử → DynamoDB hoặc S3 → URL phát có hạn
```

| Phần | Thay đổi trên Sydney | Người kiểm |
| --- | --- | --- |
| HTTP API | `tts-http-api-sydney` dùng payload Lambda 2.0. CloudFront chuyển `/synthesize`, `/voices`, `/jobs/{id}`, `/history` và `/history/{id}` sang API Gateway. Các route vẫn xác thực `X-Demo-Token`. | M1, M4 |
| Tổng hợp giọng | Thêm Amazon Polly Standard, xuất MP3 22,05 kHz. Catalog đưa ra Anh Mỹ, Anh Úc, Nhật và Hàn. Giọng dùng thử là Joanna (`en-US`). Tiếng Việt tiếp tục dùng Azure Speech hoặc Gemini TTS. | M2 |
| Dữ liệu | `tts-jobs-sydney` ghi metadata của các job mới từ mọi nguồn giọng. Khóa gồm `userId` và `jobId`. Mỗi lần cập nhật kiểm `version`. Job cũ tiếp tục đọc và cập nhật ở S3. | M3 |
| Điều phối | Submit giữ HTTP `202`, chạy worker bất đồng bộ và giữ giới hạn ký tự hiện có. Lịch sử và thống kê đọc chung hai nơi lưu. | M5 |
| Phát và hosting | MP3 vẫn ở S3 private. API tạo URL có thời hạn khi đọc job. Web và app gửi `provider: "polly"` khi người dùng chọn Amazon Polly. | M4 |

Polly có danh sách giọng theo engine và vùng. Bản này chọn Standard ở Sydney. Nguồn đọc Polly hỗ trợ tốc độ, dùng sắc thái tự nhiên. Audio Truyện cho chọn cả Polly khi catalog cung cấp giọng phù hợp. Xem [nghiệm thu và quyền từng thành viên](VAN-DAP.md). [Giọng Standard và vùng hỗ trợ](https://docs.aws.amazon.com/polly/latest/dg/standard-voices.html) · [Giới hạn SynthesizeSpeech](https://docs.aws.amazon.com/polly/latest/APIReference/API_SynthesizeSpeech.html)

Trên bản Sydney hiện tại, CloudFront đưa cả dịch, OCR, thống kê, Audio Truyện và hồ sơ giọng qua API Gateway HTTP API khi bật `EnableAwsServices`. Môi trường không bật cờ này giữ Lambda Function URL có OAC. Azure Speech là nguồn mặc định. Các key Azure và Gemini vẫn đọc từ SSM phía backend. Bản cập nhật giữ mã demo và tham số nguồn giọng của stack hiện có. AWS Academy vẫn dùng cấu hình `us-east-1`, S3 JSON và role của Lab. `EnableAwsServices` mặc định `false`.

Bảng DynamoDB dùng on-demand và TTL `expiresAt`. Item có các cột trạng thái, provider, ngôn ngữ, giọng, số ký tự, khóa MP3 và `payload` riêng chứa nội dung job để worker xử lý. Cấu hình hiện tại giữ job/audio khoảng 30 ngày. API lọc job đã hết hạn trước khi DynamoDB hoặc S3 dọn dữ liệu. Các bộ đếm hạn mức, dữ liệu Audio Truyện, hồ sơ giọng và khóa idempotency vẫn ở S3. [DynamoDB TTL](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html)

Về dọn repo, đã bỏ `deployment/config/settings.json` vì runtime lấy cấu hình từ SAM và biến môi trường, bỏ bốn biến cấu hình cũ chưa có luồng sử dụng, và dùng chung cách liệt kê job giữa lịch sử và thống kê. Nguồn triển khai nằm trong [root SAM](../deployment/template.yaml) và các template `infra/` của từng module. Hướng dẫn Azure chi tiết vẫn ở [AZURE-SPEECH.md](AZURE-SPEECH.md).

## 2. Chuẩn bị CloudShell

1. Mở **AWS Console → Asia Pacific (Sydney) → CloudShell** trong tài khoản dự án. Dùng một người phụ trách chạy changeset. Các thành viên khác có thể nghiệm thu qua CloudFront bằng mã demo hoặc dùng quyền AWS được cấp theo phần việc. Giữ mật khẩu tài khoản gốc và key dịch vụ ở người quản lý.
2. Mở thư mục gốc của bản mã mới có `deployment/template.yaml` và `deployment/scripts/demo.sh`. Gói Sydney tạo trước thay đổi này cần được thay bằng bản có tùy chọn `--with-aws-services`.

Nếu dùng ZIP, upload qua **Actions → Upload file** rồi giải nén như dưới đây. Đổi `tts-sydney-moi.zip` thành tên file đã upload. Thư mục dự án là thư mục có `deployment/`. CloudShell có thể dọn `/tmp` giữa các phiên.

```bash
TTS_SOURCE=$(mktemp -d /tmp/tts-sydney.XXXXXX)
unzip -q "$HOME/tts-sydney-moi.zip" -d "$TTS_SOURCE"
cd "$TTS_SOURCE"
```

Khai báo tài khoản bằng lệnh dưới đây. Đổi `ACCOUNT_ID_CUA_NHOM` thành đúng 12 chữ số của tài khoản dự án. Các script đối chiếu STS với giá trị này trước khi làm việc.

```bash
export TTS_SYDNEY_ACCOUNT=ACCOUNT_ID_CUA_NHOM
export AWS_REGION=ap-southeast-2 AWS_DEFAULT_REGION=ap-southeast-2 AWS_PAGER=""
aws sts get-caller-identity --query Account --output text
node --version
python3 -c 'import boto3'
bash deployment/scripts/demo.sh --help
```

Khi chỉ cập nhật backend, cần AWS CLI và Python có boto3. Bước đóng gói Gemini TTS hoặc VieNeu cần quyền tải dependency và đủ dung lượng tạm. Khi build web cần Node 22.13 trở lên. Nếu CloudShell dùng Node cũ, cài/chọn Node 22 rồi chạy lại `node --version`. [Công cụ CloudShell](https://docs.aws.amazon.com/cloudshell/latest/userguide/vm-specs.html) · [Node.js trên Amazon Linux 2023](https://docs.aws.amazon.com/linux/al2023/ug/nodejs.html)

Với stack đã dùng Azure, chạy `python3 deployment/scripts/azure.py restore-azure` trong checkout triển khai để lấy lại catalog sau khi clone. Lệnh dùng key đang lưu trong SSM, không cập nhật key. Hai file catalog sinh ra chỉ dùng khi đóng gói.

```bash
sudo dnf install -y nodejs22 nodejs22-npm
sudo alternatives --set node /usr/bin/node-22
node --version
```

Chạy lệnh chỉ đọc sau khi muốn xác nhận stack đang ở trạng thái có thể cập nhật. Stack hiện hữu thường là `CREATE_COMPLETE` hoặc `UPDATE_COMPLETE`. Nếu account là Free Plan, phần **Billing and Cost Management** hiển thị ngày và credit còn lại. Free Plan tối đa sáu tháng và kết thúc sớm nếu dùng hết credit. [Thời hạn AWS Free Plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html)

```bash
aws cloudformation describe-stacks --stack-name tts-sydney \
  --query 'Stacks[0].StackStatus' --output text
```

### Giữ cấu hình Azure hiện có

Trong cùng CloudShell, trạng thái deploy và mã demo nằm ở `~/.tts-sydney-ACCOUNT_ID/`. Khi chuyển sang thư mục source mới, nếu đã có catalog hợp lệ từ bản đã cấu hình, copy **hai file catalog** dưới đây từ thư mục source cũ. Catalog chỉ chứa dữ liệu giọng công khai. Thay đường dẫn `/tmp/THU_MUC_CU` bằng thư mục thực.

```bash
TTS_OLD_SOURCE=/tmp/THU_MUC_CU
for tts_catalog in \
  backend/m2-trung-khang/config/voices.azure.json \
  backend/m3-trung-duc/common/python/tts_common/voices.azure.json
do
  cp "$TTS_OLD_SOURCE/$tts_catalog" "$tts_catalog" || break
done
```

Nếu state/catalog cũ thiếu hoặc sai vùng, chạy `configure` trong CloudShell và nhập Azure Speech Key 1 tại prompt ẩn. Dùng đúng vùng Azure resource. Ví dụ `eastasia` dành cho resource East Asia, độc lập với vùng AWS Sydney. Với stack Sydney đã hoạt động, các key Translator/Gemini đang dùng được giữ khi cập nhật. Nếu dựng mới, cấu hình các dịch vụ tùy chọn theo hướng dẫn Azure trước khi bật cờ tương ứng. [Cấu hình Azure và Gemini](AZURE-SPEECH.md)

```bash
python3 deployment/scripts/azure.py configure --region eastasia
```

## 3. Áp dụng thay đổi

### Cập nhật đầy đủ tính năng, trừ Voice Clone

Trên stack Sydney hiện hữu, dùng cùng checkout sạch cho cả backend và web. Bỏ biến TTS_MEMBER_ACCESS nếu muốn giữ quyền hiện tại. Chạy `python3 deployment/scripts/azure.py sync-token` để khôi phục mã từ Lambda, sau đó `python3 deployment/scripts/azure.py restore-azure` để lấy catalog từ key Speech đang dùng. Không in mã vào log. Khi cập nhật, DemoToken dùng UsePreviousValue. Kiểm tra vùng và tên tham số trong ~/.tts-sydney-ACCOUNT_ID/.tts-translator.json vì tệp này có thể ghi đè cấu hình Translator hiện tại.

Nếu thiếu cấu hình, dùng `configure --region eastasia` và `configure-translator --region eastasia` với vùng thật của từng resource. Lệnh `python3 deployment/scripts/azure.py configure-gemini` ghi đè SecureString ngay khi nhập 1–5 key cách nhau bằng dấu phẩy. Bản Lambda cũ chỉ hiểu một key cần được cập nhật trước khi lưu danh sách. Chuyển key chỉ xảy ra khi HTTP 429, còn thời gian và hạn mức. Mỗi lượt thử tiêu tốn một lượt hạn mức ứng dụng. Giữ model văn bản/OCR đã kiểm nếu khác ví dụ dưới đây. TTS cố định gemini-3.8-flash-tts. Quyền truy cập từng model cần kiểm trên dự án Gemini.

```bash
python3 deployment/scripts/azure.py plan --enable-aws-services --voice-clone false \
  --gemini-parameter /tts/sydney/gemini --gemini-typo true --gemini-translation true \
  --gemini-emotion true --gemini-ocr true --gemini-tts true \
  --typo-model gemini-3.1-flash-lite --typo-timeout-seconds 12 \
  --gemini-model gemini-3.6-flash --ocr-model gemini-3.5-flash-lite
```

Đây là phương án thay cho lệnh plan tối thiểu dưới đây. Khi tắt VieNeu, template tạm bỏ VoiceCloneLayer và bỏ qua model. Nếu stack đang bật VieNeu, cần xem tác động tắt trước khi áp dụng. Artifact có tiền tố releases/ theo mã băm nguồn. Tạo plan mới nếu thay đổi source. Sau khi duyệt, chạy apply và web như bên dưới. Không chạy lại plan tối thiểu trước apply.

### Cập nhật riêng Gemini sửa chính tả

Dùng checkout chứa bản sửa sau khi đã xác minh tài khoản Sydney theo mục 2. Nếu thiếu state/catalog Azure hoặc khác với stack hiện hành, chạy `python3 deployment/scripts/azure.py restore-azure`. Lệnh này khôi phục cấu hình từ stack và dùng key Speech có sẵn để tải catalog. Nếu CloudShell có tệp `.tts-translator.json`, đối chiếu vùng và tên tham số Translator trong tệp với stack trước khi lập plan vì script sẽ đọc tệp này. Bỏ `TTS_MEMBER_ACCESS` nếu cần giữ phân quyền trên stack.

Đọc tên SSM đang cấu hình và kiểm có SecureString. Lệnh chỉ in tên và loại tham số.

```bash
tts_gemini_parameter=$(aws cloudformation describe-stacks --stack-name tts-sydney \
  --query "Stacks[0].Parameters[?ParameterKey=='GeminiApiParameterName'].ParameterValue | [0]" --output text)
if [[ "$tts_gemini_parameter" == /tts/sydney/* ]]; then
  aws ssm get-parameter --name "$tts_gemini_parameter" --query 'Parameter.[Name,Type]' --output table
fi
```

Nếu stack chưa có cấu hình Gemini, chạy `python3 deployment/scripts/azure.py configure-gemini`, nhập key qua prompt kín rồi thêm `--gemini-parameter /tts/sydney/gemini` vào lệnh `plan`. Nếu tham số đã được trỏ đúng nhưng key đã hết hiệu lực, cập nhật giá trị bằng prompt kín tại đúng tham số. `configure-gemini` ghi vào `/tts/sydney/gemini`. Khi thay key đang dùng, cache trong Lambda có thể giữ giá trị cũ đến 60 giây.

```bash
unset TTS_MEMBER_ACCESS
python3 deployment/scripts/azure.py plan --gemini-typo true \
  --typo-model gemini-3.1-flash-lite --typo-timeout-seconds 12
```

Kiểm tra Change Set của `tts-sydney` và nested stacks. Đối chiếu ba tham số chính tả, `DemoToken` và các cấu hình provider đang bật. Nếu `plan` báo không có thay đổi, bỏ qua `apply`.

```bash
python3 deployment/scripts/azure.py apply
```

```bash
bash deployment/scripts/sandbox.sh web
bash deployment/scripts/sandbox.sh e2e-typo
```

`e2e-typo` phải in `PASS POST /text/correct` cho cả `vi-VN` và `en-US`. Hai mẫu phải được sửa đúng trong giới hạn 20 giây của giao diện. Phản hồi `skipped`, sai nội dung hoặc từ cache đều làm lệnh thất bại. Kiểm thêm web và app với hai câu `Xin chàoo mọi người.` và `Helllo everyone.`. Trong màn Tạo giọng đọc, chọn ngôn ngữ tương ứng, bật kiểm tra chính tả, rồi xác minh màn duyệt hiện đề xuất trước khi tạo giọng. Kiểm nút bỏ qua bằng một câu mới.

```bash
aws logs tail /aws/lambda/tts-submit-sydney --since 15m \
  --filter-pattern '{ ($.operation = "correct") || ($.operation = "gemini_correction_provider") }'
```

Đối chiếu `keyLookupMs`, `quotaMs`, `providerMs` và `reviewMs` để xác định bước chiếm thời gian. Nếu nhận `FEATURE_UNAVAILABLE`, kiểm tra cờ bật và cấu hình được truyền đến Submit. `GEMINI_KEY_UNAVAILABLE` hướng tới tên SSM, quyền đọc/giải mã hoặc định dạng danh sách key. `GEMINI_AUTH` liên quan đến key và quyền truy cập dự án Google. `GEMINI_MODEL` yêu cầu kiểm tra tên model và quyền dùng model đó. `GEMINI_QUOTA` là hạn mức Google, `GEMINI_DAILY_LIMIT` là hạn mức ứng dụng, còn `GEMINI_QUOTA_UNAVAILABLE` là lỗi trong bước lưu bộ đếm S3.

### Cập nhật backend trước

Chọn một lúc không có job đang xử lý. Lập changeset, xem dòng thay đổi ở từng nested stack, rồi thực thi sau khi xác nhận tài nguyên và tài khoản đúng. `plan` chuẩn bị gói triển khai và changeset. `apply` là bước bắt đầu thay đổi stack.

```bash
python3 deployment/scripts/azure.py plan --enable-aws-services
```

Đối chiếu changeset trong **CloudFormation → tts-sydney → Change sets**. Lần đầu bật dự kiến thêm HTTP API, routes, Lambda permission, log group và bảng DynamoDB. Lambda nhận env/quyền bổ sung. CloudFront distribution hiện có nhận origin và cache behaviors mới. Kiểm tra `WebBucket`, `JobsBucket`, `AudioBucket`, `Distribution` và `JobsTable` hiện hữu giữ nguyên, kể cả những dòng `Replacement=Conditional` nếu xuất hiện. Tài nguyên phiên bản như Lambda Layer có thể nhận phiên bản mới. [Xem changeset của nested stack](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/change-sets-for-nested-stacks.html)

```bash
python3 deployment/scripts/azure.py apply
```

Đợi stack root và nested stack hoàn tất. Nếu `plan` báo không có thay đổi, chuyển sang kiểm Outputs. Lệnh sau chỉ in các giá trị công khai hoặc tên tài nguyên phục vụ nghiệm thu.

```bash
aws cloudformation describe-stacks --stack-name tts-sydney \
  --query "Stacks[0].Outputs[?OutputKey=='WebDomain' || OutputKey=='HttpApiEndpoint' || OutputKey=='JobsTableName' || OutputKey=='AudioBucketName'].[OutputKey,OutputValue]" \
  --output table
```

Khi bản web đã sẵn sàng, build và upload từ **cùng bản mã có phần gửi lựa chọn Polly**. Script dùng bucket, distribution và domain từ Outputs rồi đợi CloudFront làm mới cache.

```bash
bash deployment/scripts/sandbox.sh web
bash deployment/scripts/demo.sh --check
# Khi có cấu hình Gemini, kiểm riêng hai câu Việt và Anh có thể phát sinh phí
bash deployment/scripts/sandbox.sh e2e-typo
```

### Cập nhật backend và web cùng một lượt

Nếu đã có cấu hình nguồn giọng, có thể dùng lệnh dưới đây để lập changeset, xem danh sách thay đổi, xác nhận bằng `APPLY`, cập nhật stack và upload web. Dùng cách này khi bản web đã được duyệt.

```bash
bash deployment/scripts/demo.sh --with-aws-services
```

Với tài khoản dựng lần đầu và muốn bật cả Translator/Gemini, thêm `--azure-region eastasia --translator-region eastasia --with-gemini`, thay từng vùng theo resource của nhóm. Prompt lưu key vào SSM. Bước cấu hình Translator kiểm bằng một bản dịch ngắn; chỉ dùng các cờ đó khi cần cấu hình mới hoặc đổi key. VieNeu cần tải model vào JobsBucket trước khi bật theo hướng dẫn của M2. [Cấu hình nguồn giọng và dịch](AZURE-SPEECH.md) · [M2](../backend/m2-trung-khang/README.md)

Bạn có thể kiểm bản frontend mới trên Mac trước khi thay web đang phục vụ. Lệnh dưới đây dùng API AWS chung cho web local và Expo Go. Thay domain bằng `WebDomain` của stack. Mã demo nhập riêng trên mỗi thiết bị tại **Cài đặt → Kết nối**. Lấy mã trong CloudShell bằng `bash deployment/scripts/sandbox.sh ma` và giữ trong nhóm.

```bash
npm run dev -- --api-url https://TEN-MIEN.cloudfront.net
```

## 4. Nghiệm thu và chia việc

| Thành viên | Thao tác | Bằng chứng đạt |
| --- | --- | --- |
| M1 | Kiểm `HttpApiEndpoint`, route và log group `/aws/apigateway/tts-http-api-sydney`. | `/voices` sai mã trả `401`, mã hợp lệ trả `200`. Log có lượt `ANY /synthesize` trả `202` qua API Gateway. |
| M2 | Trên web mở **Tạo giọng đọc**, chọn **Amazon Polly → Tiếng Anh (Mỹ) → Joanna**, nhập `This is the Sydney speech synthesis demo.` rồi tạo bản thu. | Job `DONE`, provider `polly`, engine `standard`. Nghe đủ câu và tải được MP3. |
| M3 | Đối chiếu `jobId` vừa tạo tại DynamoDB và tệp trong `AudioBucketName`. Mở lại một bản thu cũ từ trước khi nâng cấp. | Job mới có item trong bảng, `audioKey` trỏ đúng MP3 S3 và bản cũ phát được qua lịch sử. |
| M4 | Phát, tạm dừng, tua và tải trên web. Mở app với cùng API/mã demo. | Web và app cùng thấy bản thu mới, trình phát bắt đầu và tua tới đúng vị trí. |
| M5 | Tạo một bản Azure tiếng Việt. Nếu Gemini đã bật, thử một bản ngắn từ nguồn đó. Kiểm lịch sử và luồng dịch/OCR đang dùng. | Cả job mới từ các nguồn đã bật và job cũ xuất hiện đúng. Lỗi provider hiển thị trạng thái lỗi thay vì báo có MP3. |

M1 có thể đọc các lượt gần đây sau khi M2 tạo bản mẫu. Log thiết kế chỉ ghi request ID, route và trạng thái.

```bash
aws logs tail /aws/apigateway/tts-http-api-sydney --since 10m
```

Để kiểm metadata mà không in nội dung văn bản, điền `jobId` của bản mẫu vừa tạo vào `TTS_JOB_ID`. `audioKey` là khóa S3, dùng ở lệnh kế tiếp để kiểm kiểu và kích thước tệp. Chỉ giữ ID, trạng thái và các kết quả này trong bằng chứng nhóm.

```bash
TTS_JOB_ID=MA_JOB_MAU_VUA_TAO
aws dynamodb get-item --table-name tts-jobs-sydney --consistent-read \
  --key "{\"userId\":{\"S\":\"demo\"},\"jobId\":{\"S\":\"$TTS_JOB_ID\"}}" \
  --projection-expression 'jobId,#state,provider,audioKey,version' \
  --expression-attribute-names '{"#state":"status"}' --output json

TTS_AUDIO_BUCKET=TEN_BUCKET_TU_OUTPUT
TTS_AUDIO_KEY="audio/demo/$TTS_JOB_ID.mp3"
aws s3api head-object --bucket "$TTS_AUDIO_BUCKET" --key "$TTS_AUDIO_KEY" \
  --query '{Type:ContentType,Bytes:ContentLength}' --output table

bash deployment/scripts/sandbox.sh audio "$TTS_JOB_ID"
```

`PASS MP3 Range HTTP 206` xác nhận API cấp link phát có hỗ trợ tải từng phần cho đúng bản thu đã chỉ định. Nếu bỏ jobId, script chọn bản DONE trong 20 mục gần nhất. Lượt này cần kết hợp với nghe trực tiếp bản Polly và đối chiếu đúng jobId ở DynamoDB. Nếu trả `SKIP`, tạo bản mẫu và đợi `DONE` rồi chạy lại. Sau khi ghi bằng chứng, có thể xóa **bản mẫu vừa tạo** qua lịch sử để kiểm dọn item DynamoDB và MP3.

## 5. Khi có lỗi hoặc cập nhật lần sau

| Hiện tượng | Cách xử lý |
| --- | --- |
| `AccessDenied` hoặc `CREATE_FAILED` | Mở **CloudFormation → Events** của root và nested stack lỗi. Ghi tên resource, action bị từ chối và vùng. `DescribeVoices` thành công chỉ chứng minh quyền gọi action đó. Cần thử tạo MP3 để xác minh quyền runtime của worker. |
| `401` ở `/voices` | Kiểm URL CloudFront và mã ở **Cài đặt → Kết nối**. Dùng mã từ cùng stack `tts-sydney`. |
| Catalog chưa có Amazon Polly | Kiểm Outputs có `HttpApiEndpoint` và `JobsTableName`. Xem `POLLY_ENABLED` ở `tts-voices-sydney` và `tts-synthesize-sydney` trong Lambda. Kiểm web đã build từ bản mã mới và CloudFront đã hoàn tất invalidation. |
| Polly báo lỗi giọng hoặc ngôn ngữ | Thử Joanna với văn bản Anh Mỹ. Chọn tiếng Việt qua Azure hoặc Gemini. Kiểm engine Standard và vùng Sydney trước khi thử các giọng khác. |
| Job `DONE` nhưng phát lỗi | Chạy kiểm `audio`, thử mở lại bản thu từ lịch sử để lấy URL mới. Kiểm S3 bằng `head-object`. Dùng jobId, HTTP status và log đã che thông tin để báo lỗi. |
| Stack đã xong, upload web lỗi | Sửa Node hoặc dung lượng CloudShell rồi chạy lại `sandbox.sh web`. Cập nhật riêng web dùng cùng bucket/distribution của stack. |
| Metadata DynamoDB đã có nhưng bản thu biến mất sau đổi cấu hình | Kiểm `JOBS_TABLE` ở các Lambda submit, worker, history và stats. Giữ `EnableAwsServices=true` cùng bảng đã tạo. Hạ về source trước tích hợp có thể làm API chỉ thấy job S3. |

Sau khi bật trên Sydney, các changeset tiếp theo từ source mới giữ tham số stack đã lưu. Tiếp tục nâng cấp trên `tts-sydney` để giữ domain và dữ liệu. Bảng có chính sách giữ lại khi xóa/thay stack và có TTL để dọn item; việc xóa stack có thể làm mất kết nối đến bảng. Khi cập nhật thất bại, đọc Events và xử lý nguyên nhân trên stack hiện hữu. Push Git chỉ cập nhật mã nguồn; đợt này triển khai thủ công qua changeset hoặc lệnh upload web.

## 6. Kiểm thử đã chạy local

- Backend M1/M2/M3/M5 đạt tổng cộng 409 test. Bộ runtime local đạt 24 test. Luồng Sydney mô phỏng event HTTP API v2 và phản hồi Polly, dùng Moto cho DynamoDB/S3. Ca này kiểm cả bản cũ, CAS, lịch sử phân trang, thống kê và xóa bản thu.
- Web build thành công và đạt 150 test. App qua typecheck, lint, 112 test và Expo export iOS/Android. Phần giao diện chỉ đổi dữ liệu gửi khi chọn nguồn giọng. Bố cục đang chỉnh ở Figma được làm độc lập.
- `cfn-lint` đạt cho root và các template con ở `ap-southeast-2` và `us-east-1`. Changeset được kiểm local bằng fixture có nested stack.
- Các lượt kiểm local dùng dữ liệu mẫu. Checklist ở mục 4 là phần còn lại để xác nhận dịch vụ thực và thiết bị thật.

## Nghe thử giọng và xuất bản mẫu riêng

Web và app phát clip có sẵn, tối đa 8 giây theo thời gian audio. Gemini dùng 30 mẫu WAV công khai của Google tại `https://www.gstatic.com/aistudio/voices/samples/<voice>.wav`; mẫu bằng tiếng Anh và được ghi rõ trên giao diện, độc lập với ngôn ngữ chọn khi tạo bản thu. Azure dùng danh sách 214 mẫu chính thức lấy từ [Microsoft Voice Gallery](https://speech.microsoft.com/portal/voicegallery), tại `https://ai.azure.com/speechassetscache/ttsvoice/Masterpieces/`. Tên tệp phân biệt chữ hoa/chữ thường, được lưu trong danh sách dùng chung cho web/app. Chỉ metadata đường dẫn được đóng gói trong frontend, không đưa WAV vào Lambda hoặc bản build. Các URL công khai này cần thiết bị truy cập được Google/Microsoft; không dùng key và không gửi văn bản người dùng.

Polly và các giọng Azure chưa có trong danh sách công khai tiếp tục đọc `/voice-samples/v1/<provider>/<locale>/<voice>.mp3` từ bucket web riêng tư qua CloudFront. Nếu thiếu mẫu Polly, xem danh sách bằng `python3 deployment/scripts/publish_voice_samples.py --polly`, sau đó thêm `--publish` để tạo các mẫu còn thiếu. Azure ngoài danh sách công khai dùng `--voice azure/<locale>/<voiceId>` khi đã khôi phục catalog. Script mặc định chỉ lập danh sách; `--publish` gọi TTS có thể tính phí và tải MP3 lên S3. Mỗi MP3 tối đa 8 giây và 128 KiB; chạy lại dùng object hiện có. Mẫu Gemini và Azure chính thức không cần bước xuất bản này. VieNeu dùng mẫu hồ sơ riêng tư đã có.

Mỗi lần nghe thử chỉ tải clip, không tạo job, không tăng lịch sử và không gọi API tổng hợp giọng. Nếu mẫu Polly/Azure riêng chưa được xuất bản hoặc mạng không tải được mẫu, giao diện báo lỗi thay vì đổi nguồn giọng. Cập nhật mã frontend cần build và chạy `bash deployment/scripts/sandbox.sh web` để thay bản desktop/mobile trên CloudFront; sửa source local chưa cập nhật website đang chạy. Lệnh upload hiện tại giữ các mẫu MP3 đã có trong bucket web.

## Cập nhật đã kiểm ngày 20/12/2026

Stack `tts-sydney` ở `ap-southeast-2` đã cập nhật thành công. Các route API của web/app đi qua HTTP API, bao gồm tài liệu, hồ sơ giọng và Audio Truyện. CloudFront giữ API không cache.

- VieNeu đã bật, dùng 15 tệp model đã khóa phiên bản và runtime Linux riêng trên S3. Worker dùng 3008 MiB RAM, 900 giây và /tmp 6144 MiB. Tài khoản này từ chối mức RAM 3072 MiB.
- Polly, Azure Speech, Gemini TTS và VieNeu đã tạo được MP3 qua CloudFront. Bản thử VieNeu dùng mẫu giọng tổng hợp. Đã kiểm định dạng MP3, thời lượng và hỗ trợ Range. Một job Polly DONE đã được đối chiếu với DynamoDB.
- Sửa chính tả Việt/Anh và dịch Gemini dùng `gemini-3.5-flash-lite`, đã thử đạt. Model Gemini TTS giữ riêng. OCR và Azure Translator đã trả kết quả thật.
- Audio Truyện Polly đã tạo được MP3. Đã thử xóa dự án bằng DELETE có body qua API Gateway.
- Kính mobile iOS dùng NativeTabs theo SeamNest. Bản mobile web trên CloudFront giữ thanh nổi và màu xanh HCMUTE. Đã kiểm bốn kích thước trình duyệt, sáng/tối. Thao tác native trên iPhone/Android thật cần nghiệm thu trên thiết bị.
- Expo Go dùng chung dữ liệu AWS khi chạy `npm run dev -- --api-url https://d1j49z6vywke4u.cloudfront.net` từ gốc repo.

## Trợ lý TTS và Phiên dịch Live

Web và app mở `wss://<WebDomain>/live`. CloudFront chuyển WebSocket qua VPC Origin đến relay EC2. Relay gọi Gemini Live qua TLS và dùng mã truy cập của người mở phiên khi gọi HTTP API Sydney. Khi trợ lý cần tạo MP3, luồng Lambda chọn Gemini TTS, lưu âm thanh và metadata vào cùng S3/DynamoDB đang dùng. Bản thu xuất hiện trong lịch sử của mã đã gửi yêu cầu và được đưa vào trình phát chung. Mã chỉ đọc vẫn bị API từ chối tạo bản thu.

### Triển khai

Chạy bằng tài khoản Sydney đã cấu hình Gemini TTS và Gemini SecureString. Chọn subnet thuộc VPC có Internet Gateway, còn địa chỉ riêng cho VPC Origin và có đường HTTPS ra Gemini và AWS. Relay dùng một EC2 Graviton `t4g.micro`, gp3 8 GiB và IPv4 ra Internet. Cổng 8080 chỉ nhận kết nối từ CloudFront. Lần đầu dùng prefix list, các lần cập nhật sau dùng security group do CloudFront tạo trong VPC. SSH luôn đóng. Kiểm tra credit AWS trước khi để relay chạy liên tục. Key lấy từ Parameter Store theo instance role khi mở phiên. Trình duyệt gửi mã trong gói mở WebSocket sau khi TLS được thiết lập.

```bash
export TTS_SYDNEY_ACCOUNT=TAI_KHOAN_SYDNEY
bash deployment/live/deploy.sh SUBNET_ID
python3 deployment/scripts/azure.py plan --enable-aws-services --enable-live
```

`deploy.sh` tạo hoặc cập nhật stack `tts-sydney-live` và đưa gói relay lên S3. `plan` chuẩn bị change set nối VPC Origin vào CloudFront. Kiểm tra change set và xác nhận distribution hiện có được giữ. Nếu `plan` báo không có thay đổi, bỏ qua bước `apply`.

```bash
python3 deployment/scripts/azure.py apply
```

Chờ CloudFront cập nhật xong rồi xuất bản web từ cùng bản mã.

```bash
bash deployment/scripts/sandbox.sh web
```

Mở web Sydney hoặc chạy app bằng `npm run dev -- --api-url https://<WebDomain>`. Truy cập `https://<WebDomain>/live` qua HTTP để xem tình trạng relay. Phiên WebSocket cần mã hợp lệ và Gemini Live hoạt động. Relay dùng tối đa hai phiên đồng thời, tối đa 10 phút mỗi phiên và mặc định 20 phút mỗi ngày UTC, tính trong bộ nhớ tiến trình. Khởi động lại relay sẽ đặt lại giới hạn Live. Backend TTS quản lý giới hạn tạo MP3 riêng.
