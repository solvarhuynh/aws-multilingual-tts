# Nhóm 4 | Vấn đáp và nghiệm thu hệ thống tạo giọng đọc

## 1. Khi bấm Tạo giọng đọc, chuyện gì xảy ra?

**M4** tải giao diện từ CloudFront. HTML, CSS và JavaScript nằm trong bucket web riêng, CloudFront đọc qua OAC. App Expo chạy trên điện thoại và dùng cùng địa chỉ API. GitHub lưu mã nguồn. Đẩy commit lên GitHub hoặc kéo về CloudShell chưa cập nhật bản đang phục vụ.

1. Web/app đọc catalog bằng GET /voices. Người dùng chọn nguồn, ngôn ngữ, giọng và tốc độ. Với file, client trích văn bản. Chế độ OCR Gemini gửi trang ảnh qua /documents/recognize khi được chọn. Kiểm tra lại chữ trước khi đọc.
2. Nếu bật sửa lỗi, POST /text/correct nhận bản gốc. Người dùng duyệt hoặc bỏ qua. Trong Dịch và đọc, dịch sau khi sửa để tránh dịch sai tên và nghĩa của từ bị gõ sai. Duyệt bản dịch trước khi đọc, không yêu cầu worker dịch lần hai.
3. Client gửi POST /synthesize kèm X-Demo-Token, nội dung, lang, voice, provider, speed và các lựa chọn phù hợp. Khi thử lại cùng thao tác, giữ Idempotency-Key. Trên Sydney với EnableAwsServices=true, CloudFront chuyển đường dẫn này, /voices, /history và /jobs/* đến HTTP API. Các nhóm /text/*, /documents/*, /voice-profiles* và /audiobooks* dùng Lambda URL có OAC. Đối chiếu từng behavior trong frontend/infra.
4. **M1** kiểm tra mã, quyền, phương thức và đường dẫn, gán phạm vi rồi gọi Lambda nghiệp vụ. **M5** kiểm tra dữ liệu, hạn mức và yêu cầu trùng, tạo job PENDING và gọi worker bằng Lambda Invoke kiểu Event. HTTP 202 chỉ xác nhận tiếp nhận. **Trigger** là sự kiện khởi chạy hàm. Ở đây người dùng gọi HTTP, còn worker nhận sự kiện bất đồng bộ từ hàm submit.
5. **M2** nhận quyền xử lý job, chuyển PROCESSING, gọi nguồn đã chọn, ghép các phần MP3 và lưu vào S3 audio riêng tư. **M3** cung cấp lớp dùng chung quản lý dữ liệu. Sydney ghi metadata job mới vào DynamoDB khi bật dịch vụ AWS, vẫn đọc job S3 cũ. Văn bản và tiến độ thuộc dữ liệu job, cần bảo vệ như tệp âm thanh. Xem [hợp đồng dữ liệu](CONVENTIONS.md).
6. Client hỏi GET /jobs/{id}. DONE mới cho phát bằng liên kết S3 có hạn, FAILED trả mã lỗi. Khi liên kết cũ hết hạn, tải chi tiết lại. Muốn chứng minh đề bài, chọn Amazon Polly và giọng Standard thực có trong /voices, lưu bằng chứng cùng job ở DynamoDB, S3 và trình phát. Bản Azure hay Gemini chỉ chứng minh luồng mở rộng.

## 2. Ai được phép dùng và sửa hệ thống?

Người quản trị AWS dùng danh tính riêng, có MFA và quyền theo công việc. M1–M5 là phân công của nhóm. Kiểm tra thực tế tại IAM → Roles → Permissions của từng Lambda và trust policy dành cho Lambda. Kiểm cả quyền tài nguyên của Lambda, bucket policy và Block Public Access. Role chạy hàm tách khỏi quyền người triển khai. OAC giới hạn truy cập origin, còn API kiểm quyền nghiệp vụ. Không phát mật khẩu tài khoản AWS cho nhóm.

<a id="ma-thanh-vien"></a>
### 2.1. Mã thành viên

Mã chung dùng vùng demo cũ. Ai biết mã chung vẫn thao tác được trong vùng đó, nên giữ riêng cho người vận hành. Mỗi mã cá nhân ánh xạ đến một vùng member-m1 … member-m5. read chỉ gọi GET, full cho phép thao tác nghiệp vụ trong vùng đó. Đổi mã cùng thành viên giữ nguyên dữ liệu. Web và app dùng cùng mã để xem cùng lịch sử. Đây là mã mang quyền, chưa có đăng nhập cá nhân, hết hạn theo phiên hay quản trị IAM từ app.

Sau khi thiết lập tài khoản và cấu hình theo [hướng dẫn Sydney](AWS-SYDNEY.md), người giữ mã chạy từ gốc repo trên máy tin cậy. Ví dụ cho M2 chỉ xem và tạm khóa M5. Bỏ hai tùy chọn nếu cả năm người cùng được tạo bản thu.

```bash
export TTS_MEMBER_ACCESS="$(python3 deployment/scripts/member_keys.py --read-only m2 --disable m5)"
test -n "$TTS_MEMBER_ACCESS" && python3 deployment/scripts/azure.py plan
unset TTS_MEMBER_ACCESS
```

Xem changeset, đối chiếu đúng stack rồi mới chạy apply theo hướng dẫn. File riêng ở ~/.tts-members/m1 … m5, chỉ cấp từng file qua kênh riêng. Truyền cho stack danh sách quyền và SHA-256. Giữ bản sao mã an toàn ngoài CloudShell. Mỗi lần chạy lại phải nêu đủ danh sách hạn chế, thêm --rotate m1 để đổi mã M1. Không đặt biến khi muốn giữ cấu hình stack, đặt off để tắt mã riêng. Xóa file ở máy chưa thu hồi quyền trên cloud. Đổi hoặc khóa mã và áp dụng lại stack. Dùng sync-token chỉ khôi phục mã demo của router.

Không chia sẻ URL ký sẵn. Người có URL có thể tải trong thời hạn hiệu lực dù vừa đổi mã, xem [cơ chế presigned URL](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html). Không ghi mã, văn bản riêng hay URL có chữ ký vào ảnh và log. Đăng xuất hoặc xóa dữ liệu trình duyệt/app trên máy mượn, bao gồm bản nháp.

### 2.2. Nếu nhập mã HTML hoặc nhiều ngôn ngữ?

Văn bản được coi là dữ liệu. Hiển thị dưới dạng text, tránh đưa trực tiếp vào HTML và escape khi ghép SSML. Kiểm thử bằng chuỗi chứa dấu nhỏ hơn, lớn hơn, dấu nháy và dấu & ở ô nhập, lịch sử và bảng sửa lỗi. Tiêu chí là không sinh phần tử HTML, không thực thi script. Việc đọc thành tiếng các ký hiệu tùy bộ tổng hợp. Xem [hướng dẫn OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html).

Chế độ tự nhận diện phân tích văn bản. Khi phát hiện trộn ngôn ngữ hoặc không chắc, chọn thủ công. Mỗi lượt dùng một giọng và một ngôn ngữ đích. Tên riêng, tiếng Anh xen trong câu tiếng Việt có thể đọc sai. Để kiểm soát phát âm, chia đoạn và chọn giọng phù hợp. Chọn Tạo giọng đọc nếu không cần dịch.

## 3. Khi có lỗi hoặc nhiều người dùng

- Router từ chối mã sai trước khi chuyển tiếp. Submit từ chối dữ liệu lỗi trước khi tạo bản thu. Nếu kết quả gọi bất đồng bộ chưa rõ, tra job và thử lại với cùng khóa, tránh bấm tạo mới liên tục.
- Cùng phạm vi và khóa, cùng dữ liệu thì dùng kết quả xử lý khóa cũ. Thay nội dung với khóa cũ gây xung đột. Hai khóa mới cho cùng một câu vẫn có thể tạo hai bản thu. Lease và ghi có điều kiện ngăn worker cũ ghi đè. Không cam kết nhà cung cấp chỉ tính phí đúng một lần khi mất kết nối.
- Nếu sửa lỗi bị bỏ qua, status=skipped khác checked. Nếu dịch lỗi thì chưa có bản dịch để duyệt. Nếu TTS lỗi, không coi MP3 đã xong. Kiểm tra retry có giới hạn trong EventInvokeConfig, xem [AWS Lambda async](https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-error-handling.html). Job khác có thể chạy độc lập nếu dịch vụ còn đáp ứng.
- CloudWatch → Logs Insights, chọn log group router, submit, worker và history cùng khung giờ. Lọc theo jobId hoặc correlationId, đối chiếu status, errorCode, attempt, durationMs. Xem Errors, Throttles, Duration, ConcurrentExecutions và trạng thái alarm/SNS. Khi đông người, theo dõi hạn mức Lambda, S3, DynamoDB và quota từng provider trước khi tăng concurrency.
- Chi phí thực lấy tại Billing → Cost Explorer, lọc theo ngày, Service và Region, kiểm tra thêm chi phí toàn cầu, credit và hạn gói. Tách số trước và sau credit. Lambda tính theo lần gọi và thời gian nhân RAM, có phần lưu tạm vượt mức miễn phí. Polly theo ký tự và loại giọng. API Gateway theo lượt gọi, S3 theo lưu trữ và yêu cầu, DynamoDB theo cấu hình đọc ghi và dung lượng, CloudFront theo lưu lượng và yêu cầu, CloudWatch theo log và giám sát. Azure và Gemini kiểm riêng ở nhà cung cấp. Không dùng số dư credit làm chi phí dự án. [Cost Explorer](https://docs.aws.amazon.com/cost-management/latest/userguide/ce-what-is.html)

## 4. Bảng kiểm kỹ thuật

| Mức | Kiểm tra | Dấu hiệu cần có hoặc cách xử lý |
|---|---|---|
| P0 | Wheel 3.12 | Đóng gói x86_64 với manylinux_2_28, 2_27 và 2014. Không lấy site-packages macOS. |
| P0 | VoiceCloneLayer | Layer chỉ giữ thông tin tệp và digest. Runtime riêng tư ở S3, kiểm SHA-256 trước giải nén vào /tmp. Chặn worker cộng layer đạt 250 MiB. [Giới hạn Lambda](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html) |
| P0 | Reset CloudShell | Kiểm đúng account, vùng, stack. Chạy python3 deployment/scripts/azure.py sync-token. Không tự tạo token thay cho stack đang chạy. |
| P0 | Model | Tạo stack cơ sở trước. Dùng publish_voice_clone_model.py của M2. Kiểm prefix đúng, revision, manifest, đủ từng object, kích thước, checksum lúc tải. Nếu thiếu thì sửa upload trước khi bật. |
| P0 | Sửa lỗi | Cập nhật Lambda trước khi nhập nhiều key. configure-gemini lưu 1–5 key vào SSM. Chỉ chuyển key khi 429 trong thời gian còn lại, không cộng quota cùng dự án. Bật --gemini-typo true với --gemini-parameter đúng, thử tiếng Việt và tiếng Anh. |
| P0 | Bí mật | Kiểm diff và file được track, loại env thật, mã và bản ghi. Nếu từng lộ, thu hồi tại nguồn và đổi ngay. |
| P1 | Worker VieNeu | Mặc định khi bật dùng 3072 MiB, 900 giây, /tmp 6144 MiB. Kiểm REPORT của lần chạy nguội và lần kế tiếp trước khi kết luận đủ. |
| P1 | Native | Kiểm ELF, sau đó cần chạy thật và loại trừ ImportError, lỗi thư viện động hay lỗi ONNX trên Amazon Linux. |
| P1 | Artifact | Tạo plan mới nếu source đổi, so LastModified, CodeSha256 và phiên bản layer trong Lambda sau apply. |
| P1 | Cache | Chạy sandbox.sh web, đợi invalidation, so HTML desktop và mobile. API không được trả Hit từ CloudFront. |
| P1 | HTTP 200 | Xem trạng thái nghiệp vụ, provider, giọng, nghe MP3 và kiểm Range 206. Với nhại giọng, dùng mẫu được phép, kiểm đúng giọng, không tính âm thanh thay thế. |
| P1 | Quyền | Nếu AccessDenied ghi action và resource đã che thông tin. Lab dùng LabRole theo [ma trận](../backend/m1-minh-ly/reference/SANDBOX-PERMISSIONS.md). Bản ZIP không cần ECR. Không tự cấp quyền quản trị. |
| P1 | Rollback | Xem Events ở stack con, tìm lỗi đầu tiên. UPDATE_ROLLBACK_COMPLETE cho lập plan lại. UPDATE_ROLLBACK_FAILED cần xử lý nguyên nhân và hoàn tất rollback. ROLLBACK_COMPLETE khi tạo mới cần phương án bảo toàn dữ liệu trước khi dựng lại. |
| P1 | E2E | Chạy các ca phần 5. Chỉ ghi đạt khi có đầu ra và bằng chứng thực tế. |

## 5. Thứ tự demo và ảnh cần chụp

1. M1 chụp CloudFormation → Resources, HTTP API → Routes/Integrations, Lambda → Triggers và quyền đã che ARN. M4 chụp CloudFront → Origins, Behaviors, trạng thái invalidation, S3 web → Permissions. Không mở Environment variables hay giá trị SSM khi quay màn hình.
2. M2 chọn giọng Polly tiếng Anh trong catalog, nghe thử rồi tạo một câu mới. Thử thêm Azure tiếng Việt, Gemini có sắc thái và chương truyện Polly. Mỗi lần nghe thử thật có thể dùng quota. So trạng thái, provider, thời lượng và nghe tệp.
3. M3 đối chiếu cùng mã job trong DynamoDB, object MP3 riêng tư trong S3, phát và tua trên thiết bị khác cùng mã. Thử mã khác đọc và xóa job, xác minh bản gốc còn. Mã read phải bị từ chối khi POST hoặc DELETE.
4. M5 thử lỗi gõ tiếng Việt và Anh, duyệt trước khi dịch, từ chối sửa, thử lại khi lỗi và gửi trùng. OCR ảnh mẫu kiểm chữ trước khi thay bản nháp. Đối chiếu CloudWatch. Kiểm thử live có thể phát sinh phí.
5. M4 thử màn nhỏ, xoay ngang, bàn phím, giảm chuyển động, phát/dừng, đổi giọng, nhập tài liệu, xóa bản thu mẫu. Sau khi được phép, chạy bash deployment/scripts/sandbox.sh e2e-cf để kiểm API và trạng thái sửa lỗi, hoặc audio để kiểm bản có sẵn. Ghi ngày, commit, vùng, kết quả và phần chưa kiểm.

## 6. Đồng bộ CloudShell

Tải riêng deployment/scripts/cloudshell-sync.sh từ máy về CloudShell bằng Actions → Upload file. Chạy `bash "$HOME/cloudshell-sync.sh"` rồi `cd "$HOME/aws-multilingual-tts"`. Lần đầu clone main, các lần sau kiểm tra repo, nhánh và thay đổi trước khi fast-forward. Nếu repo riêng tư, cần quyền GitHub cá nhân. Không dán token vào URL. Thư mục cũ hoặc bản giải nén giữ nguyên. Chỉ có code đã push lên main mới được tải xuống. Sau đó xem [quy trình Sydney](AWS-SYDNEY.md) trước khi tạo changeset. Không đồng bộ secret hay tự deploy.

## 7. Đối chiếu Sydney

Ngày 20/12/2026, nhóm kiểm tra bằng AWS CLI ở `ap-southeast-2`. Bộ minh chứng gồm 11 ảnh bảng cấu hình và một PDF dựng từ kết quả CLI. Khi cần ảnh Console, chụp theo mục 5.

| Hạng mục | Kết quả quan sát | Việc cần kiểm khi nghiệm thu |
|---|---|---|
| Hạ tầng | Stack `tts-sydney` ở trạng thái UPDATE_COMPLETE, DynamoDB ACTIVE. Ba bucket chặn truy cập công khai. CloudFront tắt cache cho API. | Tạo bản Polly mới, đối chiếu mã job với metadata và nghe MP3. |
| Gemini | Đã bật sửa chính tả, model `gemini-3.6-flash`, thời gian chờ 8 giây. | Template local đặt 20 giây. Sau triển khai kiểm cả gợi ý sửa tiếng Việt và Anh. Chưa đủ dữ liệu để kết luận nguyên nhân timeout. |
| VieNeu | `VoiceCloneEnabled=false`, không có object dưới prefix model đã kiểm. | Đưa đủ model lên S3, đối chiếu manifest và runtime, bật tính năng rồi thử với mẫu có sự đồng ý. |
| CloudWatch | Hai cảnh báo ở trạng thái INSUFFICIENT_DATA. | Kiểm lại số liệu và trạng thái sau khi chạy demo. |

Bản local đạt 712 ca kiểm thử gồm 410 ca backend, 30 ca tích hợp local, 155 ca web và 117 ca app. Kết quả này chưa xác nhận chất lượng giọng, quyền thực tế của từng mã trên AWS hay thao tác trên iPhone và Android thật. Script đồng bộ Git đã được thử với kho thử nghiệm cục bộ, chưa chạy trong CloudShell của nhóm.
