# Dự toán chi phí AWS Sydney

> **Ngày tra cứu giá:** 29/11/2026
> **Stack:** tts-sydney · **Region:** ap-southeast-2 (Sydney)
> **Tiền tệ:** USD, giá pay-as-you-go, chưa tính thuế hoặc credit tài khoản.

Đây là tài liệu mẫu để trình bày với giảng viên và lập estimate trong [AWS Pricing Calculator](https://calculator.aws/). Đây **không phải hóa đơn dự kiến chính xác**: giá, free tier, credit, thuế, tỷ giá và cách AWS đo usage có thể thay đổi. Khi nghiệm thu, hãy đối chiếu **Billing → Cost Explorer** của đúng tài khoản và region.

## 1. Phạm vi dự toán

Phạm vi là bản AWS cá nhân Sydney với Env=sydney, region ap-southeast-2, CreateExecutionRoles=true và EnableAwsServices=true. Root SAM cần cả hai cờ cuối để bật nhóm dịch vụ Sydney; nếu chỉ bật `EnableAwsServices`, API Gateway, Polly và DynamoDB vẫn không được tạo:

~~~text
Web/app → CloudFront → HTTP API → Lambda router
                                  ├─ submit → DynamoDB → Lambda worker → Polly → S3 audio
                                  └─ history/voices/jobs → DynamoDB hoặc S3 → URL phát có hạn
~~~

Tài liệu tính CloudFront PriceClass_100, ba bucket S3 (web, jobs, audio), API Gateway HTTP API, các Lambda router/submit/stats/history/voices/worker, DynamoDB on-demand, Polly Standard, CloudWatch Logs/alarms và SNS. Jobs/audio có lifecycle mặc định 30 ngày. Job cũ vẫn có thể nằm trong S3; job mới được ghi vào DynamoDB.

Azure Speech/Translator, Gemini và VieNeu là dịch vụ ngoài AWS, cần dự toán riêng từ nhà cung cấp tương ứng. Dự toán này không gồm AWS Academy (us-east-1, mặc định EnableAwsServices=false), thuế, AWS Support, KMS nâng cao, backup, replication hoặc dịch vụ không được tạo trong stack Sydney.

## 2. Thành phần AWS trong stack

| Nhóm | Tài nguyên | Cách tính chính |
| --- | --- | --- |
| Hosting | S3 WebBucket, CloudFront distribution, OAC | S3 storage/request; CloudFront viewer requests và data transfer out cho web/API |
| API | HTTP API, stage $default, route Sydney | Số HTTP API request; Lambda phía sau tính riêng |
| Compute | Lambda router, submit, stats, history, voices, synthesize | Request + GB-second; retry và polling làm tăng usage |
| Metadata/audio | S3 JobsBucket, AudioBucket, DynamoDB JobsTable | S3 storage/request và data transfer audio; DynamoDB RRU/WRU/storage |
| Tổng hợp | Amazon Polly Standard | Số ký tự thực sự được Polly xử lý |
| Giám sát | CloudWatch logs, 2 alarm router, SNS topic | Log ingest/storage/query; alarm metric-month; publish và delivery |
| Triển khai | CloudFormation/SAM, Lambda layer | Không có phí CloudFormation riêng; artifact upload và usage resource vẫn có thể bị tính |

PriceClass_100 giới hạn phạm vi edge locations của CloudFront; đây không phải một mức phí cố định. Chi phí CloudFront phụ thuộc vị trí người dùng, số request và dung lượng truyền ra.

## 3. Đơn giá tham chiếu

Các giá tham khảo dưới đây được tra ngày 29/11/2026. Dùng Calculator với đúng region và tier trước khi chốt số nộp; Billing là căn cứ cuối cùng.

| Dịch vụ | Đơn vị | Giá tham chiếu | Ghi chú |
| --- | --- | ---: | --- |
| Polly Standard | 1 triệu ký tự | **$4.00** | Free tier 5 triệu ký tự/tháng cho tài khoản đủ điều kiện. [Giá Polly](https://aws.amazon.com/polly/pricing/) |
| Lambda requests | 1 triệu request | **$0.20** | Giá bậc đầu x86; free tier phụ thuộc tài khoản. [Giá Lambda](https://aws.amazon.com/lambda/pricing/) |
| Lambda duration | 1 GB-second | **$0.0000166667** | GB-second = memory (GB) × runtime (giây). |
| S3 Standard Sydney | 1 GB-month | **$0.025** | Bậc storage đầu tiên. [Giá S3](https://aws.amazon.com/s3/pricing/) |
| S3 PUT/COPY/POST/LIST | 1.000 request | **$0.0055** | Upload, ghi và list object. |
| S3 GET/other | 10.000 request | **$0.0044** | Tương đương $0.00044/1.000 request. |
| DynamoDB on-demand WRU | 1 triệu write request unit | **$0.71** | Sydney; một WRU tối đa 1 KB mỗi lần ghi. |
| DynamoDB on-demand RRU | 1 triệu read request unit | **$0.1425** | Sydney; kích thước và consistency quyết định RRU. |
| DynamoDB Standard storage | 1 GB-month | **$0.285** | Bảng giá có free tier 25 GB cho tài khoản đủ điều kiện. [Giá DynamoDB](https://aws.amazon.com/dynamodb/pricing/) |
| CloudWatch Logs ingest | 1 GB nhận vào | **$0.67** | Giá tham chiếu Sydney; archive/Logs Insights có thể thêm phí. [Giá CloudWatch](https://aws.amazon.com/cloudwatch/pricing/) |
| CloudWatch standard alarm | 1 alarm metric-month | **$0.10** | Template M1 có hai alarm router; free tier/credit tùy tài khoản. |
| SNS publish | 1 triệu API publish | **$0.50** sau mức miễn phí đầu tiên | Email/SMS/HTTP delivery có giá riêng. [Giá SNS](https://aws.amazon.com/sns/pricing/) |
| API Gateway HTTP API | 1 triệu request | **Lấy từ Calculator** | Chọn HTTP API và Sydney. Không áp giá REST API. [Giá API Gateway](https://aws.amazon.com/api-gateway/pricing/) |
| CloudFront | Request và GB truyền ra | **Lấy từ Calculator** | Phụ thuộc edge location, khối lượng và tier. [Giá CloudFront](https://aws.amazon.com/cloudfront/pricing/) |

AWS công bố offer JSON theo region: [Polly Sydney](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonPolly/current/ap-southeast-2/index.json), [Lambda Sydney](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSLambda/current/ap-southeast-2/index.json), [S3 Sydney](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/ap-southeast-2/index.json), [DynamoDB Sydney](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonDynamoDB/current/ap-southeast-2/index.json), [API Gateway Sydney](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonApiGateway/current/ap-southeast-2/index.json), [CloudFront global](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudFront/current/index.json).

## 4. Công thức

### Polly

~~~text
polly_chars_m = tổng ký tự gửi Polly / 1.000.000
polly_cost = polly_chars_m × $4.00
~~~

Nếu tài khoản còn F ký tự free tier:

~~~text
polly_cost_after_free = max(0, tổng_ký_tự - F) / 1.000.000 × $4.00
~~~

Tính theo ký tự provider ghi nhận, không theo phút audio. Chia text thành chunk nội bộ không làm giảm tổng ký tự cần tính.

### Lambda

~~~text
request_cost = tổng_invocation / 1.000.000 × $0.20
duration_cost = tổng_GB_second × $0.0000166667
GB-second = (MemorySize_MiB / 1024) × runtime_seconds
~~~

Ước lượng riêng từng function. Async retry, worker callback và polling làm tăng invocations. Nếu bật VieNeu, worker có thể dùng 3072 MiB và runtime dài hơn; lập kịch bản riêng.

### S3

~~~text
storage_cost = GB-month × $0.025
put_cost = PUT_COPY_POST_LIST / 1.000 × $0.0055
get_cost = GET_other / 10.000 × $0.0044
transfer_cost = GB_audio_to_internet × rate theo vùng/bậc trong Calculator
~~~

Cộng usage của cả ba bucket. Audio MP3 đang private và phát qua presigned URL S3 nên tính data transfer từ S3 ra Internet theo Calculator; không tính nhầm luồng này vào CloudFront. Lifecycle 30 ngày giới hạn storage nhưng chạy bất đồng bộ, không xóa object đúng từng giây. Đếm request do upload web, ghi job/audio, đọc lịch sử và phát file.

### DynamoDB on-demand

~~~text
write_cost = WRU / 1.000.000 × $0.71
read_cost = RRU / 1.000.000 × $0.1425
storage_cost = max(0, GB-month - free_storage_GB) × $0.285
total = write_cost + read_cost + storage_cost
~~~

Đếm units theo kích thước item và consistency, không chỉ số lần gọi API. Submit, worker checkpoint/CAS, history pagination và xóa job đều có thể phát sinh request.

### API Gateway, CloudFront, CloudWatch và SNS

~~~text
api_cost = HTTP_API_requests / 1.000.000 × rate_HTTP_API_Sydney
cloudfront_request_cost = requests × rate tương ứng trong Calculator
cloudfront_transfer_cost = viewer_GB_out × rate theo edge/tier
log_cost = GB_ingested × rate CloudWatch Sydney
alarm_cost = số_alarm_metric × $0.10
sns_cost = max(0, publish - free_publish) / 1.000.000 × $0.50
~~~

Nhập HTTP API riêng với REST API. Với CloudFront, dùng GB người xem tải xuống, không dùng GB lưu trong S3 thay thế. Khi MP3 phát qua CloudFront, xem breakdown của Calculator/Billing để tránh cộng trùng data transfer. HTTP API và CloudFront chưa được chốt đơn giá trong ví dụ vì cần chọn đúng SKU/tier trong Calculator.

## 5. Ví dụ minh họa (usage giả định)

Ví dụ không phải số đo thực tế hoặc cam kết hóa đơn. Giả sử một tháng có 150 job Polly, mỗi job trung bình 5.000 ký tự (750.000 ký tự tổng; trung bình 25.000 ký tự/ngày, nằm trong giới hạn mặc định 30.000); 20.000 Lambda invocations; 700 GB-second; 1 GB-month S3; 3.000 S3 PUT/LIST; 50.000 S3 GET; 2.000 WRU; 20.000 RRU; 0,1 GB-month DynamoDB; 0,1 GB log; hai alarm; 10 SNS publish. Nếu lượt dùng dồn vào ít ngày hơn và vượt quota ngày, cần giảm job/ngày trong dự toán.

| Hạng mục | Phép tính | Trước free tier |
| --- | --- | ---: |
| Polly | `0,75M × $4/M` | **$3.0000** |
| Lambda requests | `20.000 / 1M × $0,20` | $0.0040 |
| Lambda duration | `700 × $0,0000166667` | $0.0117 |
| S3 storage | `1 × $0,025` | $0.0250 |
| S3 PUT/LIST | `3.000 / 1.000 × $0,0055` | $0.0165 |
| S3 GET | `50.000 / 10.000 × $0,0044` | $0.0220 |
| DynamoDB writes | `2.000 / 1M × $0,71` | $0.0014 |
| DynamoDB reads | `20.000 / 1M × $0,1425` | $0.0029 |
| DynamoDB storage | 0,1 GB nằm trong mốc free tier tham chiếu 25 GB | $0.0000 |
| CloudWatch log ingest | `0,1 × $0,67` | $0.0670 |
| CloudWatch alarms | `2 × $0,10` | $0.2000 |
| SNS publish | 10, dưới mức miễn phí đầu tiên | $0.0000 |
| **Subtotal các khoản đã tính** | Chưa gồm API Gateway, CloudFront và các mục chưa định giá bên dưới | **$3.3504** |

Nếu tài khoản còn đủ điều kiện cho 5 triệu ký tự Polly free tier, dòng Polly trong ví dụ có thể giảm về $0 và subtotal các khoản đã tính còn khoảng **$0.35**. Nếu free tier không áp dụng, subtotal tham chiếu là **$3.35**. Đây vẫn chưa phải tổng hóa đơn: cần cộng API Gateway, CloudFront, truyền MP3 từ S3 ra Internet, lưu trữ log, truy vấn log, bậc/tier giá, các phí liên quan khác và thuế nếu có. Free tier/credits không được trừ ở bảng này.

### Độ nhạy riêng của Polly khi workload/quota cho phép

| Ký tự Polly/tháng | Trước free tier | Sau 5M ký tự free tier nếu đủ điều kiện |
| ---: | ---: | ---: |
| 5 triệu | $20 | $0 |
| 25 triệu | $100 | $80 |
| 100 triệu | $400 | $380 |

Đây chỉ là chi phí Polly; các mức trên vượt quota ký tự/ngày mặc định của stack và chỉ phù hợp nếu workload được phân phối hoặc quota được thay đổi hợp lệ. Với nhiều lượt nghe lại, S3 data transfer của MP3 private có thể đáng kể dù chỉ tạo MP3 một lần. Audio hiện không có CloudFront origin riêng trong template.

## 6. Phí deploy một lần và phí vận hành

**Deploy:** CloudFormation/SAM không có khoản phí triển khai riêng. Artifact SAM upload lên S3 có thể tạo request/storage nhỏ; API Gateway, CloudFront, Lambda, S3 và DynamoDB được tính theo usage sau khi resource được tạo và sử dụng. Không tự tạo thêm tài nguyên để thử dự toán; chỉ dùng changeset đã được giao.

**Vận hành:** Lambda tính request/duration; DynamoDB tính request/storage; S3 tính storage/request; Polly tính ký tự; CloudFront/API Gateway tính traffic; CloudWatch tính log/alarm/query; SNS tính publish/delivery. Lambda không tính duration khi idle. DynamoDB on-demand không provision capacity cố định nhưng request/storage vẫn tính. Hai alarm có thể tạo phí metric-month. Audio Azure/Gemini nằm ở hóa đơn provider ngoài AWS.

## 7. Nhập estimate vào AWS Pricing Calculator

1. Tạo estimate mới, chọn region **Australia (Sydney)** cho dịch vụ regional.
2. **Lambda:** nhập invocations/duration riêng cho 6 function, x86, memory theo template; cộng retry nếu kịch bản có retry.
3. **API Gateway:** chọn **HTTP API**, nhập request và data transfer/payload theo tháng. Ghi rate Calculator trả về; không chọn REST API.
4. **Polly:** chọn Standard, nhập tổng ký tự/tháng; ghi rõ có trừ free tier không.
5. **S3:** nhập Standard storage của ba bucket, PUT/COPY/POST/LIST, GET và transfer.
6. **DynamoDB:** chọn on-demand, Standard table, nhập WRU, RRU và GB-month; không nhập provisioned capacity.
7. **CloudFront:** nhập viewer requests và GB data transfer out của web/API theo phạm vi PriceClass_100/địa lý người dùng. Tách GB audio tải qua presigned S3 URL ở mục S3.
8. **CloudWatch/SNS:** nhập hai standard alarm metrics, log ingest/archive/query và publish/delivery dự kiến.
9. Lưu estimate cùng ngày, region, giả định usage, free tier/credit; ghi Azure/Gemini/VieNeu chưa tính trong total AWS.

| Giả định lưu cùng estimate | Giá trị |
| --- | --- |
| Stack/region | tts-sydney / ap-southeast-2 |
| Ngày tra giá | 29/11/2026 hoặc ngày cập nhật mới nhất |
| Job và ký tự | job/tháng; ký tự trung bình/job |
| Playback/transfer | lượt nghe/tháng; GB viewer tải xuống |
| Retention | 30 ngày cho jobs/audio |
| Free tier/credits | Đủ điều kiện hay không; số dư còn lại |
| Ngoài AWS | Azure Speech/Translator, Gemini, VieNeu |

## 8. Đối chiếu sau khi demo

Sau khi tạo và nghe job Polly mới theo [hướng dẫn nghiệm thu Sydney](AWS-SYDNEY.md), đối chiếu cùng một khoảng ngày: ký tự Polly; Lambda invocation/duration/retry; API Gateway requests; CloudFront requests/GB web/API out; S3 storage/request/GB audio out; DynamoDB WRU/RRU/storage; CloudWatch log bytes/alarms và SNS publish. Trong Billing → Cost Explorer, lọc region **Asia Pacific (Sydney)** và nhóm theo Service hoặc Usage type. Nếu Cost Explorer chưa được bật trên tài khoản, bật trước; dữ liệu chi phí có thể cập nhật trễ.

Ghi lại tổng cuối cùng trong bảng này sau khi đã nhập các số usage thực tế. Không điền `0` cho một dịch vụ chỉ vì chưa thấy dữ liệu; kiểm đúng khoảng ngày, region, Service và Usage type trước.

| Hạng mục | Dự toán Calculator (USD/tháng) | Thực tế Cost Explorer (USD) | Chênh lệch | Giải thích |
| --- | ---: | ---: | ---: | --- |
| Polly Standard | — | — | — | |
| Lambda | — | — | — | |
| API Gateway HTTP API | — | — | — | |
| S3 (storage, request, audio transfer) | — | — | — | |
| DynamoDB | — | — | — | |
| CloudFront | — | — | — | |
| CloudWatch và SNS | — | — | — | |
| Thuế/credit (ghi riêng) | — | — | — | |
| **Tổng AWS** | **—** | **—** | **—** | |

Không lưu key, token, văn bản riêng, presigned URL đầy đủ hoặc dữ liệu người dùng trong bằng chứng. Trình bày gross estimate và amount sau credit riêng. Giải thích chênh lệch bằng traffic, retry, polling, log, retention và lượt phát; giữ nguyên giả định ban đầu để phép so sánh có ý nghĩa.

## 9. Cách giải thích ngắn với giảng viên

> Stack Sydney không có một khoản “phí deploy” cố định. CloudFormation tạo tài nguyên; hóa đơn phát sinh theo request, thời gian Lambda, ký tự Polly, dung lượng S3/DynamoDB, log/alarms và dữ liệu CloudFront/API truyền ra. Nhóm công bố workload giả định, tính bằng AWS Pricing Calculator đúng region, rồi so sánh Cost Explorer sau demo. Azure/Gemini được trình bày riêng vì không nằm trong hóa đơn AWS.

## 10. Giới hạn và trạng thái

- Ví dụ ở mục 5 là giả định, không phải usage được đo và không nâng trạng thái triển khai.
- Chưa có bản billing của đủ một tháng; subtotal không phải cam kết ngân sách.
- Cập nhật giá trước khi nộp nếu ngày tra cứu đã cũ, nhất là API Gateway, CloudFront, free tier và credits.
- Nếu bật VieNeu, Gemini hoặc tăng retention/traffic, lập scenario mới và tách phí provider ngoài AWS.
- Tài liệu này không bật Budget/Billing alarm, không deploy và không gọi dịch vụ live.

## Tài liệu liên quan

- [Triển khai và nghiệm thu Sydney](AWS-SYDNEY.md)
- [Kiến trúc](ARCHITECTURE.md)
- [Hợp đồng API](CONVENTIONS.md)
- [Root SAM](../deployment/template.yaml)
