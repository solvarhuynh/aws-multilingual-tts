# Báo cáo và chi phí vận hành

Tài liệu tập hợp khung trình bày báo cáo, tiêu chí nghiệm thu và dữ liệu chi phí của dự án. Câu hỏi, câu trả lời ngắn và bảng kiểm demo được giữ riêng tại [VAN-DAP](VAN-DAP.md). Kiến trúc và hợp đồng kỹ thuật được duy trì riêng tại [ARCHITECTURE](ARCHITECTURE.md) và [CONVENTIONS](CONVENTIONS.md); lệnh triển khai nằm trong [hướng dẫn Sydney](AWS-SYDNEY.md) hoặc [hướng dẫn Azure và AWS Academy](AZURE-SPEECH.md).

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

## Vấn đáp và kiểm tra trước buổi demo

[Bản ôn vấn đáp](VAN-DAP.md) giữ các ý chính, câu trả lời, bảng kiểm kỹ thuật, trình tự demo, cách đồng bộ CloudShell và bằng chứng Sydney đã ghi nhận. Nội dung này được duy trì trong file riêng để tiện học và bổ sung.

<a id="ma-thanh-vien"></a>
Cấu hình mã và quyền thành viên xem tại [mục 2.1 của bản vấn đáp](VAN-DAP.md#ma-thanh-vien). Hướng xử lý stack rollback và kiểm tra trước demo xem [bảng kiểm kỹ thuật](VAN-DAP.md#4-bảng-kiểm-kỹ-thuật).

## 8. Nghiệm thu các nội dung góp ý

Bảng dưới liên kết các góp ý với tiêu chí nghiệm thu. Phần hỏi đáp để ôn tập được giữ tại [VAN-DAP](VAN-DAP.md). Các tiêu chí cần đối chiếu trên đúng bản triển khai; chúng không tự xác nhận một tính năng đã chạy trên AWS.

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
