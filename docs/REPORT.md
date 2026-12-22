# Phân công viết báo cáo đồ án

Tài liệu dùng để chuẩn bị năm chương của báo cáo AWS Multilingual TTS. Phân công dựa trên phạm vi từng mô-đun và thứ tự chương đã thống nhất. Mỗi thành viên có phần cần viết, vị trí tra mã và minh chứng cần chuẩn bị.

| Chương | Thành viên | Phần báo cáo | Thư mục phụ trách |
| --- | --- | --- | --- |
| 1 | Hà Đinh Minh Lý | Kiến trúc và triển khai đám mây | [Router và hạ tầng](../backend/m1-minh-ly/) · [Triển khai](../deployment/) |
| 2 | Huỳnh Cao Trung Đức | Lưu trữ, lịch sử và đánh giá hệ thống | [Dữ liệu và lịch sử](../backend/m3-trung-duc/) |
| 3 | Nguyễn Trung Khang | Worker và các nguồn tổng hợp giọng nói | [Worker và danh mục giọng](../backend/m2-trung-khang/) |
| 4 | Bùi Nguyễn Nguyên Khang | Giao diện web, ứng dụng và kịch bản demo | [Frontend](../frontend/) |
| 5 | Huỳnh Trung Nghĩa | Điều phối yêu cầu và chức năng nâng cao | [Tiếp nhận và điều phối](../backend/m5-trung-nghia/) |

## Chương 1 — Kiến trúc và triển khai đám mây · Minh Lý

| Mục | Nội dung cần viết |
| --- | --- |
| 1.1. Kiến trúc tại Sydney | Vẽ đường tải web từ S3 qua CloudFront, đường gọi API qua HTTP API và Lambda, đường truy cập MP3 bằng URL ký. Chỉ ra nơi xác thực mã demo, định tuyến và bàn giao yêu cầu cho khâu điều phối. |
| 1.2. Lựa chọn môi trường | Đối chiếu Sydney với AWS Academy về vùng, đường vào API, nguồn giọng và nơi lưu metadata. Gắn từng dịch vụ bắt buộc của đề với luồng Sydney. Diễn giải phương án Academy theo các quyền đã kiểm trong phiên được ghi nhận. |
| 1.3. Triển khai, quyền và giám sát | Trình bày vai trò của SAM, template con, Change Set, IAM và SSM SecureString. Giải thích cách dùng CloudWatch/SNS để theo dõi lỗi, cùng giới hạn của mã truy cập dùng chung. Nếu đưa Live vào sơ đồ, mô tả đường CloudFront đến relay EC2 riêng với đường HTTP API. |
| 1.4. Chi phí theo kịch bản sử dụng | Nêu giả định tải, đơn giá, đơn vị tính và phạm vi. Đối chiếu dự toán với chi phí đo được theo cùng kỳ khi có đủ dữ liệu, tách AWS và dịch vụ ngoài AWS. Nếu tính chi phí Live, ghi riêng phần EC2, ổ đĩa và IPv4 trong kỳ có sử dụng relay. |

Vị trí tra mã gồm [root SAM](../deployment/template.yaml), [router HTTP](../backend/m1-minh-ly/http/app.py) với `handler()`, [template bảo mật và giám sát](../backend/m1-minh-ly/infra/api-security.yaml) và [hạ tầng relay Live](../deployment/live/template.yaml).

Minh Lý chuẩn bị sơ đồ kiến trúc Sydney, bảng so sánh môi trường và bảng chi phí. Với minh chứng AWS, ưu tiên cấu hình hoặc log đã che dữ liệu, nối lần gọi API với kết quả của bản thu nhóm chọn. Đơn giá, dữ liệu và phương pháp tính được tổng hợp tại [phụ lục chi phí](#chi-phi). [Nghiệm thu Sydney](AWS-SYDNEY.md#4-nghiệm-thu-và-chia-việc) · [Nhật ký triển khai và kiểm quyền](../backend/m1-minh-ly/CHANGELOG.md)

## Chương 2 — Lưu trữ, lịch sử và đánh giá hệ thống · Trung Đức

| Mục | Nội dung cần viết |
| --- | --- |
| 2.1. Mô hình dữ liệu của một bản thu | Giải thích liên hệ giữa phạm vi truy cập, mã tác vụ, trạng thái, phiên bản và khóa tệp âm thanh. Mô tả DynamoDB cho job mới tại Sydney, S3 cho MP3 và khả năng đọc job JSON cũ. Giải thích cập nhật có điều kiện bằng version hoặc ETag để tránh hai tiến trình ghi đè nhau. |
| 2.2. Tra cứu lịch sử và phát lại | Mô tả truy vấn job, phân trang lịch sử, cấp URL ký khi đọc bản thu và xử lý link hết hạn. Phân biệt thời hạn truy cập của URL với thời gian lưu dữ liệu. |
| 2.3. Đánh giá theo môi trường | Tổng hợp kết quả đã ghi theo local, Academy và Sydney. Nêu môi trường, phép đo, phạm vi kiểm và giới hạn của từng đợt. |
| 2.4. Đối chiếu yêu cầu và nghiệm thu | Theo cùng một mã tác vụ từ HTTP `202` qua trạng thái `DONE` đến item DynamoDB, object S3 và bản thu phát được. Tổng hợp kết quả đạt được, bài học và hướng phát triển chung ở phần kết luận. |

Vị trí tra mã gồm [repository dữ liệu](../backend/m3-trung-duc/common/python/tts_common/db.py), [ghi metadata DynamoDB](../backend/m3-trung-duc/common/python/tts_common/job_table.py) với `put()`, [lưu MP3](../backend/m3-trung-duc/common/python/tts_common/storage.py) với `put_audio()` và [API lịch sử](../backend/m3-trung-duc/history/app.py) với `_list_history()`, `_audio_url()`.

Trung Đức dùng bảng nơi lưu dữ liệu và một hình đối chiếu metadata với object MP3 có cùng mã tác vụ. Có thể thêm trường hợp phát lại job cũ hoặc cấp lại URL. Giữ đủ thông tin để đối chiếu và che toàn bộ phần chữ ký URL. [Kiểm thử dữ liệu](../backend/m3-trung-duc/tests/) · [Nhật ký lưu trữ và lịch sử](../backend/m3-trung-duc/CHANGELOG.md)

## Chương 3 — Worker và các nguồn tổng hợp giọng nói · Trung Khang

| Mục | Nội dung cần viết |
| --- | --- |
| 3.1. Danh mục ngôn ngữ và nguồn giọng | Giải thích quan hệ giữa locale, giọng, nguồn và engine. Nêu phạm vi Polly Standard, Azure Speech, Gemini TTS và cấu hình riêng của VieNeu theo bằng chứng tương ứng. |
| 3.2. Từ sự kiện đến tệp MP3 | Mô tả worker nhận mã tác vụ, nhận quyền xử lý, chọn bộ tích hợp nguồn giọng, tạo MP3, lưu tệp và cập nhật trạng thái. Trình bày vai trò của Azure Translator trong nhánh dịch phía worker khi cần. |
| 3.3. Văn bản dài và thử lại | Trình bày cách chia đoạn, lưu kết quả trung gian và ghép âm thanh. Giải thích cách thử lại theo loại lỗi, kiểm quyền xử lý trước khi ghi và tận dụng các phần đã hoàn tất. |
| 3.4. Kết quả tổng hợp giọng | Đưa mẫu MP3 thật và bảng đo theo nguồn, độ dài và môi trường. Tách thời gian worker xử lý với thời gian từ lúc người dùng gửi đến lúc phát được. Nêu rõ mẫu nghe thử có sẵn và bản thu tổng hợp từ văn bản. |

Vị trí tra mã gồm [API danh mục](../backend/m2-trung-khang/voices/app.py), [worker](../backend/m2-trung-khang/synthesize/app.py) với `handler()`, `_synthesize()`, [các bộ tích hợp nguồn giọng](../backend/m2-trung-khang/synthesize/providers/) và [cấu hình gọi bất đồng bộ](../backend/m2-trung-khang/infra/tts.yaml).

Trung Khang chuẩn bị sơ đồ worker tạo MP3 và bảng thời gian/độ dài của mẫu đã thử. Ưu tiên một job Polly Standard cùng mã tác vụ dùng ở Chương 2. Khi trình bày VieNeu, nêu loại mẫu tham chiếu, điều kiện có model và phạm vi đã chạy. [Kiểm thử worker và nguồn giọng](../backend/m2-trung-khang/tests/) · [Nhật ký thử nghiệm tổng hợp](../backend/m2-trung-khang/CHANGELOG.md)

## Chương 4 — Giao diện web, ứng dụng và kịch bản demo · Nguyên Khang

| Mục | Nội dung cần viết |
| --- | --- |
| 4.1. Soạn văn bản và chọn giọng | Mô tả vai trò web React/Vite và app Expo. Trình bày chọn ngôn ngữ, giọng, tốc độ, sắc thái và nghe mẫu theo khả năng từng nguồn. Gắn phát hành web với CloudFront, S3 private và OAC. |
| 4.2. Theo dõi, phát và quản lý bản thu | Giải thích giao diện nhận mã tác vụ, theo dõi tiến độ, đọc lịch sử, làm mới link phát, tua và tải MP3. Nêu điều kiện để web và app dùng chung dữ liệu. |
| 4.3. Trải nghiệm dịch và nhập tài liệu | Minh họa một lần nhập tài liệu hoặc OCR, duyệt văn bản, chọn giọng đích và tạo âm thanh. Với Audio Truyện, trình bày khung bản gốc/bản dịch và thao tác nghe hoặc thử lại. Nếu đưa Live vào báo cáo, ghi rõ nền tảng và phạm vi đã thử microphone, phiên dịch và phát âm thanh. |
| 4.4. Kịch bản demo từ gửi đến nghe | Chạy một câu Polly qua web Sydney, theo dõi đến khi hoàn tất, mở lịch sử rồi phát và tải. Dùng cùng bản thu để minh họa trên app nếu đã kiểm thiết bị. |

Vị trí tra mã gồm [luồng soạn thảo web](../frontend/web/src/hooks/useStudio.ts) với `importFile()`, `previewPart()`, `resolveReview()`, [trình phát web](../frontend/web/src/components/AudioPlayer.tsx) với `download()`, [các màn hình Expo](../frontend/app/src/app/), [phần dùng chung](../frontend/shared/) và [hạ tầng hosting](../frontend/infra/hosting.yaml).

Nguyên Khang chọn ảnh soạn thảo hoặc duyệt nội dung và một ảnh trình phát của đúng bản thu mẫu. Ghi rõ trình duyệt, web mobile hay thiết bị iOS/Android đã dùng. Kết quả build, kiểm thử trình duyệt và kiểm thiết bị thật cần ghi theo từng môi trường. [Hướng dẫn frontend](../frontend/README.md) · [Nhật ký kiểm giao diện và Live](../frontend/CHANGELOG.md)

## Chương 5 — Điều phối yêu cầu và chức năng nâng cao · Trung Nghĩa

| Mục | Nội dung cần viết |
| --- | --- |
| 5.1. Tiếp nhận và kiểm soát hạn mức | Mô tả kiểm đầu vào theo khả năng giọng, áp dụng hạn mức, tạo job chờ và giao worker bất đồng bộ. Nêu cách dùng mã tác vụ và sự kiện ghi nhận để truy vết. HTTP `202` biểu thị yêu cầu đã được tiếp nhận để xử lý; kết quả âm thanh được xác định từ trạng thái job. |
| 5.2. Chống gửi trùng và đối soát | So sánh yêu cầu gửi lại cùng khóa/cùng nội dung với cùng khóa/đổi nội dung. Giải thích cách đối soát khi chưa rõ kết quả chuyển việc hoặc job bị treo. Ghi giới hạn về giao sự kiện và số lần gọi/tính phí của nhà cung cấp. |
| 5.3. Duyệt bản dịch trước khi đọc | Trình bày preview bản dịch, duyệt hoặc chỉnh văn bản đích rồi tạo tác vụ tổng hợp riêng. Nêu vai trò của kiểm chính tả và xử lý lỗi trong luồng; bước preview chỉ trả văn bản. |
| 5.4. Audio Truyện và phạm vi chức năng mở rộng | Giải thích lập kế hoạch theo nội dung đã duyệt, cấp từng đoạn, đối soát callback/trạng thái và ghép MP3 chương. Chọn chức năng AI hoặc thống kê có minh chứng phù hợp. Khi đánh giá độ tin cậy, phân biệt kết quả kiểm thử chống trùng/phục hồi với kết quả tạo và phát bản thu thực tế. |

Vị trí tra mã gồm [tiếp nhận và điều phối](../backend/m5-trung-nghia/submit/app.py) với `_synthesize()`, [chống lặp](../backend/m5-trung-nghia/submit/idempotency.py) với `replay_if_present()`, `submit_first()`, [preview Azure](../backend/m5-trung-nghia/submit/azure_preview.py) với `preview()`, [điều phối Audio Truyện](../backend/m5-trung-nghia/submit/story_runner.py) với `start()`, `tick()` và [ghép MP3 chương](../backend/m5-trung-nghia/submit/story_chapter_merge.py) với `advance()`.

Trung Nghĩa dùng bảng ca kiểm theo khóa chống lặp, sơ đồ trạng thái job và một phép thử tích hợp đã ghi nhận. Nếu có kết quả thực trên Sydney, nối thao tác với mã job hoặc mã lượt tạo. Với ca mô phỏng, ghi điều kiện lỗi và kết quả quan sát được. [Kiểm thử điều phối và phục hồi](../backend/m5-trung-nghia/tests/) · [Nhật ký kiểm chứng](../backend/m5-trung-nghia/CHANGELOG.md)

## Phối hợp khi viết và demo

| Luồng dùng chung | Phần bàn giao giữa các chương |
| --- | --- |
| Tạo và phát bản thu Polly | Minh Lý giải thích đường API. Trung Nghĩa giải thích tiếp nhận và chuyển job. Trung Khang giải thích tổng hợp MP3. Trung Đức đối chiếu dữ liệu. Nguyên Khang trình diễn phát và tải. |
| Dịch và đọc, OCR | Nguyên Khang trình bày thao tác nhập và duyệt. Trung Nghĩa trình bày kiểm đầu vào, preview và OCR trực tuyến. Trung Khang giải thích tích hợp dịch và nguồn đọc trong worker. |
| Audio Truyện | Nguyên Khang trình bày chọn nội dung, tiến độ và phát. Trung Nghĩa giải thích điều phối và ghép chương. Trung Đức giải thích dữ liệu chương, phiên bản và bản thu. Trung Khang giải thích tổng hợp từng đoạn. |
| Trợ lý TTS và Phiên dịch Live | Minh Lý trình bày hạ tầng CloudFront và relay EC2. Nguyên Khang trình bày tương tác phiên Live. Khi trợ lý tạo bản thu, dùng các chương điều phối, worker và dữ liệu để giải thích phần xử lý được tái sử dụng. |

Dùng một bản thu Polly làm minh chứng xuyên suốt. Các chương tham chiếu cùng mã tác vụ và cùng hình/bảng khi có thể. Chương 2 tổng hợp kết quả toàn hệ thống từ minh chứng của từng chương. [Trình tự kiểm và bảng phân công nghiệm thu](AWS-SYDNEY.md#4-nghiệm-thu-và-chia-việc) · [Kịch bản vấn đáp, demo và ảnh cần chụp](VAN-DAP.md#4-thứ-tự-demo-và-ảnh-cần-chụp)

Phần viết trong báo cáo tổ chức theo vấn đề, phương pháp, thiết lập, kết quả và giới hạn. Tên file và hàm dùng cho cột minh chứng hoặc phụ lục. Mỗi kết quả ghi rõ môi trường, mẫu thử và điều đã kiểm. Các số đo độ trễ cần nói rõ mốc bắt đầu và kết thúc. Với Live, phép thử phiên dịch dùng Gemini thật ở môi trường cục bộ đã được ghi nhận. Bằng chứng WebSocket và phiên hoàn chỉnh qua CloudFront tại Sydney cần ghi riêng khi có kết quả. [Hợp đồng API và dữ liệu](CONVENTIONS.md) · [Hướng dẫn Live trên Sydney](AWS-SYDNEY.md#trợ-lý-tts-và-phiên-dịch-live)

<a id="ma-thanh-vien"></a>
Cấu hình mã và quyền thành viên xem tại [bản vấn đáp](VAN-DAP.md#ma-thanh-vien).

<a id="chi-phi"></a>

## Phụ lục chi phí

Hai tệp có 20 khoảng ngày liên tiếp. Tổng theo `AmortizedCost` là 3,507305 USD cho AWS và 7,650000 USD cho Azure/Gemini, cộng thành 11,157305 USD. Đối chiếu các dòng ngoài AWS với nhà cung cấp tương ứng. [Dữ liệu AWS](cost-report/aws-cost-report.json) · [Dữ liệu dịch vụ bổ sung](cost-report/cost-report-additional-services.json)

Kịch bản dự toán 150 tác vụ × 5.000 ký tự tương ứng 750.000 ký tự. Với giả định 4 USD cho một triệu ký tự, riêng Polly Standard là 3 USD trước ưu đãi. Khi so sánh dự toán với số đo, dùng cùng kỳ và phạm vi dịch vụ, đồng thời tách lưu lượng phát MP3 từ S3 khỏi lưu lượng web/API qua CloudFront. Dữ liệu 20 ngày hiện thiếu số lượng ký tự, tác vụ và lưu lượng để tính chi phí đơn vị. [AWS Pricing Calculator](https://calculator.aws/)
