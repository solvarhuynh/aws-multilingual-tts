# Nhóm 4 | Vấn đáp và nghiệm thu hệ thống tạo giọng đọc

Tài liệu ôn vấn đáp, giữ các ý chính để tra cứu và trình bày ngắn. Các mục 1–7 được khôi phục từ bản trước khi dọn tài liệu và cập nhật theo bằng chứng đã ghi trên main; mục 8–12 bổ sung câu hỏi và câu trả lời. Những kết quả triển khai đã ghi là bằng chứng của lần kiểm tương ứng, không phải kết quả kiểm AWS mới trong lần sửa tài liệu này. Khung báo cáo và bảng chi phí nằm tại [REPORT](REPORT.md).

## 1. Khi bấm Tạo giọng đọc, chuyện gì xảy ra?

**M4** tải giao diện từ CloudFront. HTML, CSS và JavaScript nằm trong bucket web riêng, CloudFront đọc qua OAC. App Expo chạy trên điện thoại và dùng cùng địa chỉ API. GitHub lưu mã nguồn. Đẩy commit lên GitHub hoặc kéo về CloudShell chưa cập nhật bản đang phục vụ.

1. Web/app đọc catalog bằng GET /voices. Người dùng chọn nguồn, ngôn ngữ, giọng và tốc độ. Với file, client trích văn bản. Chế độ OCR Gemini gửi trang ảnh qua /documents/recognize khi được chọn. Kiểm tra lại chữ trước khi đọc.
2. Nếu bật sửa lỗi, POST /text/correct nhận bản gốc. Người dùng duyệt hoặc bỏ qua. Trong Dịch và đọc, dịch sau khi sửa để tránh dịch sai tên và nghĩa của từ bị gõ sai. Duyệt bản dịch trước khi đọc, không yêu cầu worker dịch lần hai.
3. Client gửi POST /synthesize kèm X-Demo-Token, nội dung, lang, voice, provider, speed và các lựa chọn phù hợp. Khi thử lại cùng thao tác, giữ Idempotency-Key. Trên Sydney với EnableAwsServices=true, CloudFront chuyển toàn bộ API đến HTTP API, gồm cả /text/*, /documents/*, /voice-profiles*, /audiobooks* và /stats. Môi trường không bật HTTP API tiếp tục dùng Lambda URL có OAC. Đối chiếu từng behavior trong frontend/infra.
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
| P1 | Worker VieNeu | Mặc định khi bật dùng 3008 MiB, 900 giây, /tmp 6144 MiB. Tài khoản Sydney đã từ chối mức 3072 MiB. Kiểm REPORT của lần chạy nguội và lần kế tiếp trước khi kết luận đủ. |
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

Bảng sau giữ kết quả kiểm cấu hình ban đầu. Các phép thử dịch vụ được bổ sung sau đó nằm ở phần nghiệm thu bên dưới; không dùng trạng thái VieNeu tắt hoặc model Gemini trong bảng này để mô tả bản triển khai mới nhất.

| Hạng mục | Kết quả quan sát | Việc cần kiểm khi nghiệm thu |
|---|---|---|
| Hạ tầng | Stack `tts-sydney` ở trạng thái UPDATE_COMPLETE, DynamoDB ACTIVE. Ba bucket chặn truy cập công khai. CloudFront tắt cache cho API. | Tạo bản Polly mới, đối chiếu mã job với metadata và nghe MP3. |
| Gemini | Đã bật sửa chính tả, model `gemini-3.6-flash`, thời gian chờ 8 giây. | Template local đặt 20 giây. Sau triển khai kiểm cả gợi ý sửa tiếng Việt và Anh. Chưa đủ dữ liệu để kết luận nguyên nhân timeout. |
| VieNeu | `VoiceCloneEnabled=false`, không có object dưới prefix model đã kiểm. | Đưa đủ model lên S3, đối chiếu manifest và runtime, bật tính năng rồi thử với mẫu có sự đồng ý. |
| CloudWatch | Hai cảnh báo ở trạng thái INSUFFICIENT_DATA. | Kiểm lại số liệu và trạng thái sau khi chạy demo. |

Bản local đạt 712 ca kiểm thử gồm 410 ca backend, 30 ca tích hợp local, 155 ca web và 117 ca app. Kết quả này chưa xác nhận chất lượng giọng, quyền thực tế của từng mã trên AWS hay thao tác trên iPhone và Android thật. Script đồng bộ Git đã được thử với kho thử nghiệm cục bộ, chưa chạy trong CloudShell của nhóm.

### Nghiệm thu bổ sung đã ghi trên main

Theo [bằng chứng Sydney](AWS-SYDNEY.md#cập-nhật-đã-kiểm-ngày-20122026) và [CHANGELOG frontend](../frontend/CHANGELOG.md), bản triển khai mới đã ghi nhận:

- Toàn bộ API tính năng đi qua API Gateway HTTP API, gồm DELETE có body; CloudFront không cache API.
- Polly, Azure Speech, Gemini TTS và VieNeu đã tạo MP3 qua CloudFront; đã kiểm định dạng, thời lượng và Range. Một job Polly DONE đã đối chiếu với DynamoDB; Audio Truyện Polly đã tạo MP3.
- VieNeu đã bật, dùng 15 tệp model kiểm manifest và runtime Linux riêng trên S3. Worker dùng 3008 MiB RAM, 900 giây và /tmp 6144 MiB; mẫu kiểm là giọng tổng hợp.
- Chính tả Việt/Anh và dịch Gemini đã thử với `gemini-3.5-flash-lite`; Gemini TTS dùng model riêng. OCR và Azure Translator đã trả kết quả thật.
- Đã kiểm giao diện ở bốn kích thước trình duyệt, sáng/tối. Nghiệm thu native trên iPhone/Android thật và thử tải dài hạn vẫn là các phép kiểm riêng.

## 8. Hỏi nhanh về kiến trúc và luồng xử lý

| Câu hỏi | Trả lời ngắn |
| --- | --- |
| Dự án làm gì và đáp ứng đề bài bằng luồng nào? | Chuyển văn bản thành MP3, cho nghe, tải và xem lịch sử trên web/app. Luồng nghiệm thu đề bài là API Gateway → Lambda → Amazon Polly → S3 lưu MP3 và DynamoDB lưu metadata → web phát âm thanh. Azure/Gemini là chức năng mở rộng. |
| API Gateway, router và worker khác nhau thế nào? | API Gateway tiếp nhận HTTP. Router kiểm mã truy cập, phương thức, đường dẫn và chuyển yêu cầu. Submit kiểm dữ liệu, hạn mức và tạo tác vụ; worker xử lý tổng hợp giọng bất đồng bộ. |
| Trigger là gì; hệ thống có dùng SQS không? | Trigger là tác nhân khởi chạy hàm. Router nhận yêu cầu HTTP; submit gọi worker bằng Lambda Invoke Event. Lambda quản lý hàng đợi bất đồng bộ nội bộ; repo không triển khai hàng đợi SQS hay DLQ SQS cho luồng này. |
| Vì sao chọn bất đồng bộ; HTTP 202 có nghĩa đã có âm thanh không? | Tổng hợp giọng có thể kéo dài hơn một yêu cầu HTTP thông thường. HTTP 202 chỉ xác nhận tác vụ đã được tiếp nhận; client đọc trạng thái đến DONE mới lấy link phát. Đóng trang không đồng nghĩa hủy worker. |
| Vì sao vừa dùng S3 vừa dùng DynamoDB và có ba bucket? | DynamoDB giữ metadata job mới ở Sydney khi bật dịch vụ AWS; S3 giữ MP3, dữ liệu Audio Truyện và job JSON cũ. Ba bucket web/jobs/audio tách tài nguyên giao diện, dữ liệu nghiệp vụ và âm thanh để cấu hình quyền, vòng đời riêng. Không phải mọi dữ liệu đều chuyển vào DynamoDB. |
| Web, app, GitHub và AWS liên hệ thế nào? | GitHub giữ source. Web được build rồi đưa lên S3/CloudFront; app native chạy trên thiết bị. Hai giao diện dùng chung backend và lịch sử khi cùng API, cùng mã truy cập. Commit/push hoặc git pull trên CloudShell chưa cập nhật Lambda và web đang chạy. |

Minh chứng nên mở: sơ đồ luồng, API Gateway Routes/Integrations, Lambda, cùng mã job trong DynamoDB và object MP3 trên S3. Xem [kiến trúc](ARCHITECTURE.md) và [triển khai Sydney](AWS-SYDNEY.md).

## 9. Hỏi nhanh về phân quyền và bảo mật

| Câu hỏi | Trả lời ngắn |
| --- | --- |
| Ai có quyền quản trị AWS; mã thành viên có phải tài khoản IAM không? | Quản trị hạ tầng dùng danh tính AWS và quyền IAM riêng. Mã thành viên chỉ mang quyền nghiệp vụ read/full trong một phạm vi dữ liệu do backend gán; không cho sửa Lambda, IAM hay cấu hình AWS từ app. |
| Giấu nút trên giao diện có đủ phân quyền không? | Không. Router kiểm quyền cho từng yêu cầu. Mã read chỉ được gọi GET; POST, PUT, PATCH và DELETE bị từ chối với 403. Cần thử gọi API trực tiếp và kiểm truy cập chéo phạm vi, không chỉ nhìn giao diện. |
| OAC, mã truy cập và CORS khác nhau thế nào? | OAC bảo vệ đường CloudFront truy cập origin. Mã truy cập kiểm người gọi API trong mô hình demo. CORS quy định cách trình duyệt cho trang web đọc phản hồi; không thay thế xác thực và phân quyền. |
| API key nằm ở đâu; đổi mã có vô hiệu hóa ngay URL MP3 đã cấp không? | Key provider nằm ở backend/SSM, không đưa vào bundle hoặc Git. URL MP3 đã ký vẫn có thể dùng đến khi hết hiệu lực theo URL và credentials liên quan; đổi mã demo không tự thu hồi toàn bộ URL đã cấp. |
| Lỗi ssm:PutParameter bị explicit deny có phải do key Azure sai vùng không? | Đây là AWS từ chối quyền ghi SSM, chưa phải Azure kiểm tra key. Chính sách deny ở tổ chức phải do quản trị viên có thẩm quyền xử lý; cấp thêm Allow không ghi đè được explicit deny. Vùng Azure phải khớp resource Azure và độc lập với vùng AWS Sydney. |

Minh chứng nên mở: role và resource policy đã che thông tin nhạy cảm; phản hồi 401 khi sai mã, 403 khi mã read ghi dữ liệu, và kiểm tra không đọc/xóa được job ở phạm vi khác. Cách tạo, đổi và khóa mã giữ ở [mục 2.1](#ma-thanh-vien).

## 10. Hỏi nhanh về lỗi, dữ liệu và độ tin cậy

| Câu hỏi | Trả lời ngắn |
| --- | --- |
| Bấm hai lần có tạo hai bản thu không? | Cùng phạm vi, cùng Idempotency-Key và cùng payload sẽ dùng lại tác vụ đã gắn với khóa. Đổi payload nhưng giữ khóa trả 409. Hai khóa khác nhau vẫn có thể tạo hai tác vụ; đây không phải cơ chế loại mọi bản trùng theo nội dung. |
| Mất mạng hoặc submit timeout thì làm gì? | Xem lịch sử và trạng thái job; thử lại cùng khóa cho cùng thao tác. Với kết quả gửi worker chưa rõ, hệ thống giữ trạng thái để đối soát và không tự gửi thêm bằng phỏng đoán. Không tạo khóa mới liên tục khi chưa xác định lần trước đã được nhận hay chưa. |
| Lease và CAS giải quyết điều gì; có bảo đảm chỉ bị tính phí một lần không? | Lease giới hạn quyền xử lý trong khoảng thời gian, còn CAS chỉ cập nhật khi phiên bản dữ liệu còn khớp. Hai cơ chế hạn chế xử lý trùng và ghi đè tiến độ, nhưng không tạo giao dịch chung với provider; sự cố sau khi provider đã xử lý vẫn có nguy cơ phát sinh phí trùng. |
| Nhiều người dùng cùng lúc có được xử lý không? | Các tác vụ độc lập có thể chạy đồng thời trong giới hạn Lambda, lưu trữ và provider. Khả năng mở rộng thực tế còn chịu quota, concurrency, tốc độ API và chi phí; chưa có phép thử tải thì không khẳng định số người dùng tối đa hoặc thời gian đáp ứng cố định. |
| Đóng web/app thì Audio Truyện có chạy tiếp không? | Worker đã nhận việc vẫn xử lý. Khi completion destination được cấu hình và thông báo được chuyển thành công, callback có thể cấp đoạn tiếp theo. Chưa có bộ đối soát định kỳ độc lập; mất callback có thể làm tiến trình dừng chờ đối soát và kích hoạt lại. |
| Sửa nội dung chương hoặc tạm dừng thì âm thanh cũ được xử lý ra sao? | Kế hoạch gắn với phiên bản nội dung; không ghép tùy ý các đoạn từ phiên bản khác nhau. Pause chặn cấp việc mới, không hủy job đang chạy. Resume kiểm tra lại tiến độ và điều kiện; chỉ ghép chương khi đủ các đoạn hợp lệ của cùng kế hoạch. |
| Test local đạt và deploy thành công chứng minh những gì? | Test local xác minh các tình huống đã mô phỏng; stack cập nhật thành công xác nhận thao tác hạ tầng. Luồng chạy thực tế cần đối chiếu job, metadata, MP3 và khả năng nghe/tải. Chưa thử tải hoặc chạy dài ngày thì chưa kết luận tỷ lệ hoàn tất và mức sẵn sàng dài hạn. |

Minh chứng nên mở: cùng jobId khi gửi lại cùng khóa, lỗi 409 khi đổi payload, trạng thái PENDING → PROCESSING → DONE/FAILED và log đã loại dữ liệu nhạy cảm. Với job mới Sydney, đối soát cả DynamoDB; thiếu JSON trong S3 không đủ kết luận job chưa tồn tại. Các chính sách chi tiết nằm tại [hợp đồng API và dữ liệu](CONVENTIONS.md).

## 11. Hỏi nhanh về AI, tài liệu và các nguồn giọng

| Câu hỏi | Trả lời ngắn |
| --- | --- |
| Chính tả, dịch và tạo giọng có phải một bước không? | Đây là các thao tác riêng. Có thể duyệt sửa chính tả nguồn khi bật; Dịch và đọc cho duyệt bản dịch Azure trước khi gửi tổng hợp giọng. Endpoint sửa chữ, dịch preview và OCR không tự tạo MP3. Khi đã duyệt bản dịch, worker không dịch lại văn bản đó. |
| Gemini lỗi thì có tự dùng Azure, Polly hoặc model khác không? | Không có fallback ngầm giữa provider/model. Gemini key fallback chỉ thử key kế tiếp khi gặp HTTP 429, còn thời gian và hạn mức cho phép, tối đa năm key cấu hình. Đổi key không tự tăng quota của cùng một dự án. |
| OCR có gửi toàn bộ tài liệu lên AI; nhóm có tự huấn luyện model không? | PDF có lớp chữ được trích tại thiết bị; OCR Trên thiết bị dùng model đóng gói sẵn. Khi chọn Gemini trực tuyến, từng ảnh/trang scan được gửi qua backend và phải duyệt chữ. Repo tích hợp các model/dịch vụ có sẵn, không có quy trình huấn luyện mô hình nền tảng từ đầu. |
| Tệp 50 MiB có được gửi thẳng vào Lambda để đọc một lần không? | Không. Client trích văn bản và chia phần; giới hạn tài liệu khác giới hạn mỗi request TTS. Mỗi request TTS tối đa 10.000 ký tự theo kiểm tra backend; OCR trực tuyến nhận ảnh đã chuẩn bị tối đa 2 MiB, không nhận nguyên tệp PDF 50 MiB. |
| Nhiều ngôn ngữ, sắc thái và nghe thử có được hỗ trợ giống nhau ở mọi nguồn không? | Khả năng phụ thuộc catalog của từng nguồn và giọng. Không giả sắc thái hoặc tốc độ ngoài capability, không dùng giọng thiết bị thay âm thầm cho giọng provider. Nghe thử bằng provider có thể phát sinh quota/phí; đọc đúng tên riêng và câu trộn ngôn ngữ cần đánh giá riêng. |
| VieNeu có thuộc luồng Amazon Polly và đã được triển khai đến đâu? | VieNeu là nhánh nhại giọng riêng, không thay Polly trong nghiệm thu đề bài. Bằng chứng mới trên main ghi đã bật tại Sydney và tạo MP3 bằng mẫu giọng tổng hợp. Khi tắt tính năng, quy trình vẫn bỏ đóng gói layer và kiểm model; kết quả demo không chứng minh chất lượng với mọi mẫu giọng. |

Minh chứng nên mở: catalog thật, màn duyệt chữ/bản dịch, lựa chọn OCR, provider trong metadata và âm thanh tương ứng. Các model mặc định trong source không chứng minh key đang dùng có quyền truy cập; kiểm cấu hình backend và phản hồi thực trước demo.

## 12. Hỏi nhanh về chi phí, hiệu năng và deployment

| Câu hỏi | Trả lời ngắn |
| --- | --- |
| Chi phí được tính theo số lần deploy hay số người dùng? | Chủ yếu theo tài nguyên và usage: ký tự Polly, lần gọi/thời gian/RAM Lambda, yêu cầu API, lưu trữ và truyền dữ liệu S3, đọc/ghi DynamoDB, CloudFront, log và cảnh báo. Số người dùng chỉ là đầu vào để ước lượng usage; không có một mức phí cố định cho mỗi lần deploy toàn repo. |
| Giá tham khảo lấy ở đâu; estimate khác chi phí thực tế thế nào? | Lấy đơn giá từ trang Pricing chính thức và lập kịch bản bằng AWS Pricing Calculator. Chi phí thực đối chiếu Billing/Cost Explorer trong cùng kỳ, vùng và phạm vi dịch vụ. Azure/Gemini kiểm ở nhà cung cấp tương ứng. Công thức chung là tổng khối lượng sử dụng nhân đơn giá theo từng loại usage và bậc giá. |
| Vì sao 150 tác vụ × 5.000 ký tự được tính khoảng 3 USD? | Kịch bản có 750.000 ký tự. Với giả định Polly Standard 4 USD/triệu ký tự đã dùng trong báo cáo: 0,75 × 4 = 3 USD, chỉ riêng Polly trước ưu đãi. Cần cộng các dịch vụ còn lại và kiểm lại đơn giá; phép tính này không phải hóa đơn thực tế của cả hệ thống. |
| AWS có credit hoặc Free Tier thì dự án có chi phí bằng 0 không? | Cần tách giá trị sử dụng tài nguyên trước ưu đãi với tiền phải trả sau credit/Free Tier. Không lấy số dư credit làm chi phí dự án và không mặc định tài khoản nào cũng có cùng ưu đãi. Điều kiện tài khoản, thuế và dịch vụ ngoài AWS được đối chiếu riêng. |
| Vì sao có tổng AWS và tổng toàn hệ thống khác nhau? | AWS chỉ bao gồm phần dịch vụ AWS; tổng toàn hệ thống cộng thêm Azure Speech, Azure Translator và Gemini theo dữ liệu đối chiếu. Bảng trong [REPORT](REPORT.md#chi-phi) tổng hợp kỳ dữ liệu được cung cấp, không phải mức phí cố định mỗi tháng; một tệp tổng hợp có dòng Azure/Gemini không biến các dòng đó thành hóa đơn AWS. |
| Tại sao có lúc tạo giọng chậm; nhìn HTTP 200 có đủ kết luận chạy tốt không? | Độ trễ gồm mạng, khởi tạo Lambda, chờ worker, provider và ghi/ghép âm thanh. Cần đo từng phần và phân biệt lần chạy nguội. HTTP 200 còn phải đọc trạng thái nghiệp vụ; âm thanh cần đúng provider/giọng, nghe được, tua được và lấy lại link khi hết hạn. |
| Pull source mới rồi cần kiểm gì trước khi demo lại? | Kiểm đúng account, vùng, stack; giữ token và feature đã bật; lập plan, review changeset rồi apply theo runbook. Build/deploy web từ cùng source, chờ CloudFront invalidation, kiểm artifact và chạy E2E. Các thao tác AWS do người vận hành thực hiện theo [hướng dẫn Sydney](AWS-SYDNEY.md). |

Nguồn tra giá: [AWS Pricing Calculator](https://calculator.aws/), [Polly](https://aws.amazon.com/polly/pricing/), [Lambda](https://aws.amazon.com/lambda/pricing/), [S3](https://aws.amazon.com/s3/pricing/), [DynamoDB](https://aws.amazon.com/dynamodb/pricing/), [API Gateway](https://aws.amazon.com/api-gateway/pricing/), [CloudFront](https://aws.amazon.com/cloudfront/pricing/), [CloudWatch](https://aws.amazon.com/cloudwatch/pricing/) và [SNS](https://aws.amazon.com/sns/pricing/). Bảng chi phí và giới hạn so sánh được giữ tại [REPORT](REPORT.md#chi-phi).
