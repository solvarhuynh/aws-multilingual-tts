# Báo cáo, vấn đáp và chi phí vận hành

Tài liệu tập hợp khung trình bày, câu hỏi vấn đáp, tiêu chí nghiệm thu và dữ liệu chi phí của dự án. Kiến trúc và hợp đồng kỹ thuật được duy trì riêng tại [ARCHITECTURE](ARCHITECTURE.md) và [CONVENTIONS](CONVENTIONS.md); lệnh triển khai nằm trong [hướng dẫn Sydney](AWS-SYDNEY.md) hoặc [hướng dẫn Azure và AWS Academy](AZURE-SPEECH.md).

## Chuẩn bị báo cáo

### Đối chiếu yêu cầu đề bài

Đề bài yêu cầu API Gateway, Lambda, Amazon Polly, S3 và DynamoDB. Luồng dùng Function URL, Azure Speech và S3 JSON là phương án thay thế; nếu chưa có chấp thuận của giảng viên thì phải trình bày đúng những dịch vụ còn thiếu. Trên Sydney, nghiệm thu cần một bản thu Polly mới, metadata tương ứng trong DynamoDB và MP3 phát được từ S3. Catalog hoặc trạng thái stack riêng lẻ chưa đủ để chứng minh luồng này. Xem [nguyên tắc ghi nhận trạng thái](../AGENTS.md#3-yêu-cầu-đề-bài-và-trạng-thái-phải-diễn-đạt-đúng).

### Cấu trúc trình bày ngắn

Trong khoảng hai phút, phần trình bày cần xác định vai trò của thành phần trong luồng TTS, đầu vào và đầu ra, phương pháp xử lý, một bằng chứng hoạt động và một tình huống lỗi đã kiểm tra. Các giới hạn hoặc phần chưa nghiệm thu phải được nêu riêng. Báo cáo viết sử dụng văn phong khách quan, tổ chức theo bài toán, thiết kế, kiểm chứng và đánh giá; không kể lại tiến độ phát triển.

| Phần phụ trách | Nội dung và bằng chứng cần chuẩn bị |
| --- | --- |
| Router và hạ tầng | Định tuyến, xác thực, API Gateway/Function URL, quyền Lambda, CloudWatch và SNS; minh chứng HTTP status, cấu hình và quyền đã kiểm. |
| Tổng hợp giọng nói | Worker, provider, voice/model, quota, retry và MP3; minh chứng âm thanh thật, lỗi có kiểm soát và số đo khi có. Phân biệt Polly thuộc AWS với Azure/Gemini ngoài AWS. |
| Dữ liệu | Schema, S3/DynamoDB, lịch sử, CAS và URL có hạn; đối chiếu cùng mã tác vụ giữa metadata, object riêng tư và trình phát. |
| Web và ứng dụng | Hosting, kết nối API, duyệt văn bản, polling, phát/tải và giao diện; phân biệt kiểm trên trình duyệt với nghiệm thu thiết bị native. |
| Điều phối và độ tin cậy | Validation, idempotency, dispatch, quota, recovery, telemetry và các chức năng AI đã bật; có ca gửi trùng, lỗi, timeout và giới hạn của mô phỏng. |

### Quy tắc bằng chứng

Mỗi phép kiểm cần xác định nguồn mã, môi trường, tài khoản/vùng nếu liên quan, thao tác, kết quả và giới hạn thực tế. Dấu thời gian phục vụ truy xuất bằng chứng, không thay thế phần phân tích khoa học. Phân biệt `planned`, `coded`, `locally tested`, `sandbox verified` và `deployed & demoed`. Không đưa key, mã demo, văn bản riêng tư hoặc URL ký đầy đủ vào ảnh, log hay slide. Kết quả kiểm thử được ghi ở các mục bên dưới là bằng chứng đã lưu, không phải kết quả chạy mới mỗi lần sửa tài liệu.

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

## 8. Nghiệm thu các nội dung góp ý

Các góp ý từ buổi vấn đáp được quy về tình huống kiểm chứng thay vì duy trì một danh sách lỗi rời. Những mục dưới đây cần đối chiếu trên đúng bản triển khai; chúng không tự xác nhận một tính năng đã chạy trên AWS.

| Nội dung | Tiêu chí kiểm chứng |
| --- | --- |
| Chính tả trước khi dịch | Cho duyệt văn bản nguồn đã sửa hoặc giữ nguyên, rồi mới dịch và duyệt bản đích; thao tác hủy hoặc phản hồi muộn không tạo tác vụ ngoài ý muốn. |
| Polly trong Audio Truyện | Chọn được giọng Polly phù hợp từ catalog, tạo đoạn thật, đối chiếu provider và nghe MP3; không suy từ catalog rằng tổng hợp đã thành công. |
| Gemini key fallback | Kiểm cấu hình backend và hành vi chuyển key khi HTTP 429 trong giới hạn thời gian/quota; không ghi key vào bằng chứng hoặc bundle. |
| Nghe thử giọng | Mẫu thử sử dụng đúng nguồn và giọng đã chọn; phân biệt nghe bằng provider với giọng thiết bị. Lượt thử provider có thể phát sinh phí. |
| Độ trễ | Đo riêng thời gian HTTP tiếp nhận, chờ worker, gọi provider và lưu/ghép âm thanh; phân biệt lần gọi nguội với lần gọi tiếp theo trước khi kết luận nguyên nhân. |
| Trùng lặp và ngôn ngữ | Kiểm cùng khóa/cùng payload, cùng khóa/khác payload và hai khóa khác nhau. Với dịch cùng ngôn ngữ hoặc câu trộn ngôn ngữ, kiểm hành vi thực tế và thông báo giới hạn; không mặc định có khử trùng theo nội dung hoặc đọc chuẩn mọi ngôn ngữ. |

<a id="chi-phi"></a>
## 9. Chi phí vận hành và dữ liệu đối chiếu

### Phạm vi và nguồn dữ liệu

Stack Sydney sử dụng Lambda, API Gateway HTTP API, DynamoDB on-demand, ba bucket S3, CloudFront, Amazon Polly Standard, CloudWatch và SNS. Chi phí bao gồm yêu cầu, thời gian tính toán, dung lượng lưu trữ, truyền dữ liệu, ký tự tổng hợp và giám sát. Việc tạo stack không có một khoản phí triển khai cố định; quá trình đóng gói và vận hành vẫn có thể phát sinh phí S3 hoặc các tài nguyên tương ứng. Azure Speech, Azure Translator và Gemini phải được tính riêng với AWS.

Hai tệp dữ liệu đầu vào được giữ nguyên tại [báo cáo chi phí AWS](cost-report/aws-cost-report.json) và [báo cáo dịch vụ bổ sung](cost-report/cost-report-additional-services.json). Cả hai có 20 khoảng ngày liên tiếp; số liệu dưới đây là tổng các nhóm dịch vụ theo trường `AmortizedCost`, đơn vị USD. Tệp bổ sung chứa cả dịch vụ AWS và ngoài AWS, vì vậy không sử dụng tổng của riêng tệp này làm tổng AWS. Các dòng Azure/Gemini cần đối chiếu ở nhà cung cấp tương ứng; sự hiện diện trong tệp tổng hợp không có nghĩa chúng được AWS Cost Explorer lập hóa đơn.

| Nhà cung cấp | Dịch vụ | Tổng trong kỳ (USD) |
| --- | --- | ---: |
| AWS | Amazon Polly | 3,000000 |
| AWS | Amazon CloudWatch | 0,267000 |
| AWS | Amazon CloudFront | 0,138000 |
| AWS | Amazon S3 | 0,063500 |
| AWS | Amazon API Gateway | 0,018800 |
| AWS | AWS Lambda | 0,015700 |
| AWS | Amazon DynamoDB | 0,004300 |
| AWS | Amazon SNS | 0,000005 |
| AWS | Tổng AWS | 3,507305 |
| Microsoft | Azure Speech | 3,200000 |
| Microsoft | Azure Translator | 3,000000 |
| Google | Gemini API | 1,450000 |
| Ngoài AWS | Tổng ngoài AWS | 7,650000 |
| Tổng cộng | Toàn hệ thống | 11,157305 |

Polly chiếm khoảng 85,54% chi phí AWS; Azure và Gemini chiếm khoảng 68,56% tổng chi phí trong dữ liệu được cung cấp. Do đó, chỉ dự toán tài nguyên AWS sẽ chưa bao quát toàn bộ chi phí của các chức năng mở rộng. Credit, thuế và điều kiện free tier cần được đối chiếu riêng; không suy ra các khoản này từ bảng tổng hợp.

### Phương pháp dự toán và đối chiếu

Dự toán dựa trên khối lượng sử dụng nhân đơn giá theo vùng và bậc giá. Polly được ước lượng bằng số ký tự tính phí; Lambda bằng tổng lần gọi và GB-giây; S3 bằng GB-tháng, từng loại yêu cầu và dữ liệu truyền ra; DynamoDB bằng đơn vị đọc/ghi và dung lượng. API Gateway tính theo HTTP API requests; CloudFront theo yêu cầu và lưu lượng đến người xem; CloudWatch theo log, truy vấn và cảnh báo; SNS theo publish/delivery. Polling, retry, checkpoint và nghe lại đều có thể tăng usage dù số tác vụ mới không đổi.

Kịch bản tham chiếu 150 tác vụ × 5.000 ký tự tương ứng 750.000 ký tự/tháng. Với đơn giá tham khảo 4 USD/triệu ký tự, riêng Polly Standard là 3 USD/tháng trước ưu đãi. Đơn giá này là giả định dự toán đã dùng trong báo cáo, cần kiểm tra lại khi lập ngân sách. Khối lượng phân bổ đều trong 30 ngày tương ứng 25.000 ký tự/ngày; phân bổ dồn có thể vượt hạn mức vận hành mặc định của ứng dụng.

MP3 được phát qua URL ký S3, vì vậy cần theo dõi truyền dữ liệu S3 riêng với lưu lượng web/API qua CloudFront để tránh bỏ sót hoặc tính trùng. Giữ cùng khoảng thời gian và phạm vi dịch vụ khi so sánh estimate với số đo. Dự toán 30 ngày và khảo sát 20 ngày chưa đủ cơ sở để so sánh trực tiếp tổng tiền hoặc kết luận sai số dự toán. Hai tệp hiện không cung cấp đầy đủ lượng ký tự, số tác vụ và lưu lượng phát MP3 để tính chi phí đơn vị hay dự báo chắc chắn cho cả tháng.

Lập estimate tại [AWS Pricing Calculator](https://calculator.aws/), chọn Sydney cho dịch vụ regional và HTTP API cho API Gateway. Đối chiếu AWS tại Billing → Cost Explorer theo Service, Usage type và cùng kỳ khảo sát; kiểm riêng CloudFront toàn cầu, thuế, credit và độ trễ cập nhật. Đối chiếu Azure/Gemini tại hệ thống quản lý chi phí của từng nhà cung cấp.

Nguồn đơn giá chính thức: [Polly](https://aws.amazon.com/polly/pricing/), [Lambda](https://aws.amazon.com/lambda/pricing/), [S3](https://aws.amazon.com/s3/pricing/), [DynamoDB](https://aws.amazon.com/dynamodb/pricing/), [API Gateway](https://aws.amazon.com/api-gateway/pricing/), [CloudFront](https://aws.amazon.com/cloudfront/pricing/), [CloudWatch](https://aws.amazon.com/cloudwatch/pricing/) và [SNS](https://aws.amazon.com/sns/pricing/).
