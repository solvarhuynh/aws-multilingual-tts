<div align="center">
  <h1><img src="data/access/tts-readme-banner.svg" alt="AWS Multilingual TTS" width="100%" /></h1>

  <p>TTS Studio · Đồ án Điện toán đám mây · Nhóm 04 · HCMUTE</p>

  <p>
    <img src="https://img.shields.io/badge/Web-React%2019-61DAFB?logo=react&amp;logoColor=20232A" alt="React 19" />
    <img src="https://img.shields.io/badge/Mobile-Expo%2058-111827?logo=expo&amp;logoColor=white" alt="Expo SDK 58" />
    <img src="https://img.shields.io/badge/Backend-Python%203.12-3776AB?logo=python&amp;logoColor=white" alt="Python 3.12" />
    <img src="https://img.shields.io/badge/Infrastructure-AWS%20SAM-FF9900?logo=amazonwebservices&amp;logoColor=white" alt="AWS SAM" />
  </p>

  <p>
    <a href="#demo-trực-tuyến">Demo trực tuyến</a> ·
    <a href="#giao-diện">Giao diện</a> ·
    <a href="#tính-năng">Tính năng</a> ·
    <a href="#kiến-trúc-aws">Kiến trúc AWS</a> ·
    <a href="#chạy-local">Chạy local</a> ·
    <a href="#triển-khai">Triển khai</a> ·
    <a href="#nhóm-thực-hiện">Nhóm thực hiện</a>
  </p>
</div>

TTS Studio là ứng dụng web và iOS/Android để chuyển văn bản hoặc tài liệu thành bản thu MP3. Người dùng có thể chọn giọng, nghe mẫu, duyệt bản dịch trước khi đọc và phát hoặc tải bản thu từ lịch sử. Hệ thống dùng kiến trúc serverless trên AWS cho luồng tạo và lưu bản thu.

## Demo trực tuyến

Mở [TTS Studio trên CloudFront](https://d1j49z6vywke4u.cloudfront.net/) bằng trình duyệt trên máy tính hoặc điện thoại. Mở **Cài đặt** và nhập mã truy cập do nhóm cung cấp trong phần kết nối, sau đó chọn **Tạo giọng đọc** hoặc **Audio Truyện** để trải nghiệm. Bản mã mới trên GitHub cần được triển khai theo [hướng dẫn Sydney](docs/AWS-SYDNEY.md) trước khi xuất hiện trên website.

## Giao diện

<p align="center">
  <a href="data/access/tts-studio-overview.webp">
    <img src="data/access/tts-studio-overview.webp" alt="Màn hình Tổng quan của TTS Studio với lối vào Tạo giọng đọc, Dịch và đọc, Live, Chọn giọng đọc và Audio Truyện" width="100%" />
  </a>
</p>

## Tính năng

| Tính năng | Phạm vi |
| --- | --- |
| Tạo giọng và nghe thử | Chọn Amazon Polly Standard, Azure Speech, Gemini TTS hoặc VieNeu tùy cấu hình. Nghe clip mẫu của giọng đã chọn trước khi tạo bản thu. VieNeu dùng mẫu tham chiếu để đọc tiếng Việt. |
| Tài liệu và OCR | Nhập PDF, DOCX, TXT, Markdown hoặc ảnh. Có nhận dạng trên thiết bị và đọc ảnh qua Gemini khi được bật. |
| Chính tả và bản dịch | Có tùy chọn kiểm tra chính tả tiếng Việt và tiếng Anh bằng Gemini. Người dùng có thể xem và sửa bản dịch do Azure Translator trả về trước khi tạo giọng. |
| Audio Truyện | Tổ chức truyện thành chương, quản lý nội dung và bản dịch, tổng hợp giọng theo đoạn rồi ghép các đoạn thành MP3 của chương. |
| Bản thu | Phát, tải và quản lý lịch sử. Web và app dùng chung catalog và lịch sử khi kết nối cùng API và có cùng phạm vi truy cập. |
| Phiên dịch Live và Trợ lý TTS | Hội thoại bằng micro qua Gemini Live. Trợ lý có thể tạo bản thu qua Gemini TTS và đưa vào cùng lịch sử. |

[Hướng dẫn web và app](frontend/README.md) · [Cấu hình VieNeu local](deployment/local/voice/README.md)

## Kiến trúc AWS

Ở môi trường Sydney, CloudFront phục vụ giao diện web từ S3 và chuyển các yêu cầu API đến API Gateway. Luồng tạo bản thu chạy bất đồng bộ. Sau khi tiếp nhận yêu cầu, API trả HTTP `202` kèm mã job. Web hoặc app đọc trạng thái cho đến khi nhận được link phát có thời hạn.

<p align="center">
  <a href="data/access/aws-sydney-architecture.svg">
    <img src="data/access/aws-sydney-architecture.svg" alt="Luồng tạo và lưu MP3 trên AWS Sydney qua CloudFront, API Gateway, Lambda, DynamoDB và S3. Luồng Live qua CloudFront, EC2 Relay và Gemini Live." width="100%" />
  </a>
</p>

Sơ đồ biểu diễn luồng tạo bản thu mới. Metadata của các job cũ vẫn có thể được đọc từ S3. Phiên Live đi theo đường riêng từ CloudFront qua WebSocket đến relay EC2 và Gemini Live. Yêu cầu tạo MP3 từ Trợ lý TTS quay về luồng API trong sơ đồ. [Kiến trúc hệ thống](docs/ARCHITECTURE.md) · [Triển khai Live trên Sydney](docs/AWS-SYDNEY.md#trợ-lý-tts-và-phiên-dịch-live)

## Chạy local

Cài **Python 3.12** và **Node.js 22 từ bản 22.13**. Trên Windows, chạy các lệnh bên dưới trong Git Bash. Với điện thoại, dùng Expo Go tương thích SDK 58 và kết nối cùng mạng với máy chạy Metro.

Chạy từ gốc repo để tạo môi trường Python.

```bash
# macOS / Linux
python3.12 -m venv .venv
source .venv/bin/activate
```

```bash
# Windows / Git Bash
py -3.12 -m venv .venv
source .venv/Scripts/activate
```

Cài dependency và tạo cấu hình mẫu trên máy mới.

```bash
python -m pip install -r deployment/local/requirements.txt
npm --prefix frontend/web ci
npm --prefix frontend/app ci
test -f deployment/local/.env.local || cp deployment/local/.env.example deployment/local/.env.local
```

Điền cấu hình của các dịch vụ cần dùng vào `deployment/local/.env.local` rồi chạy `npm run dev`. Mở web tại `http://127.0.0.1:5173` hoặc quét QR trong Expo Go. Trên điện thoại, nhập mã local tại **Cài đặt → Mã truy cập**. Nhấn **Ctrl+C** để dừng launcher.

S3 và SSM được mô phỏng trong RAM. Lịch sử local mất khi dừng backend. Các thao tác tạo giọng hoặc dịch dùng quota thật của provider đã cấu hình. [Cấu hình local và xử lý lỗi](deployment/local/README.md)

### Dùng chung API đã triển khai

Nếu đã có stack AWS, tạo `.venv` và cài dependency web/app như trên, rồi chạy lệnh sau với domain CloudFront của stack.

```bash
npm run dev -- --api-url https://TEN-MIEN.cloudfront.net
```

Launcher mở web và Metro, dùng API và dữ liệu của stack đã triển khai. Nhập mã truy cập của stack trên từng giao diện. [Kết nối web và app với backend AWS](deployment/local/README.md#web-và-app-dùng-chung-backend-aws)

## Triển khai

| Môi trường | Luồng backend | Hướng dẫn |
| --- | --- | --- |
| AWS cá nhân Sydney · `ap-southeast-2` | Với `EnableAwsServices=true`, HTTP API tiếp nhận request, Amazon Polly Standard là một lựa chọn và DynamoDB lưu metadata của job mới. | [CloudShell, Change Set và nghiệm thu Sydney](docs/AWS-SYDNEY.md) |
| AWS Academy · `us-east-1` | CloudFront chuyển request tới Lambda Function URL. Azure Speech tạo MP3, metadata job lưu dạng JSON trên S3. | [Azure Speech, Translator và triển khai Academy](docs/AZURE-SPEECH.md) |

Trên stack `tts-sydney`, nhóm đã tạo MP3 qua CloudFront bằng cả bốn nguồn giọng và đối chiếu một job Polly hoàn tất với item DynamoDB. Phiên thử Trợ lý TTS đã tạo được bản thu, được xác minh qua lịch sử sau khi kết nối Live gặp lỗi. [Kết quả nghiệm thu Sydney](docs/AWS-SYDNEY.md#cập-nhật-đã-kiểm-ngày-20122026) · [Minh chứng Trợ lý TTS](frontend/CHANGELOG.md#2026-12-21---trợ-lý-tts-trên-aws-sydney)

Key dịch vụ nằm trong cấu hình backend local hoặc SSM Parameter Store trên AWS. Biến `VITE_*` và `EXPO_PUBLIC_*` chỉ chứa cấu hình công khai như URL API.

## Nhóm thực hiện

| Thành viên | Phụ trách | Mô-đun |
| --- | --- | --- |
| Hà Đình Minh Lý | Kiến trúc AWS, HTTP router, API Gateway, IAM, SAM và CloudWatch | [Backend · Hạ tầng và API](backend/m1-minh-ly/README.md) |
| Nguyễn Trung Khang | Worker tổng hợp giọng, danh mục giọng, chia đoạn văn bản dài và tích hợp provider | [Backend · Tổng hợp giọng](backend/m2-trung-khang/README.md) |
| Huỳnh Cao Trung Đức | Mô hình dữ liệu, Common Layer, DynamoDB/S3, lịch sử và URL phát | [Backend · Lưu trữ](backend/m3-trung-duc/README.md) |
| Bùi Nguyễn Nguyên Khang | Web/app, trình phát âm thanh, hosting trên S3 và CloudFront | [Frontend](frontend/README.md) |
| Huỳnh Trung Nghĩa | Kiểm tra đầu vào, quota, chống tạo trùng, điều phối và khôi phục job, kiểm thử tích hợp | [Backend · Điều phối](backend/m5-trung-nghia/README.md) |

## Cấu trúc repo

```text
backend/              Lambda, Common Layer và kiểm thử theo mô-đun
frontend/
  web/                React và Vite
  app/                React Native và Expo Router
  shared/             Logic dùng chung cho web và app
  infra/              S3 hosting, CloudFront và OAC
deployment/
  template.yaml       Template AWS SAM chính
  scripts/            Cấu hình, Change Set và cập nhật web
  live/               Hạ tầng relay cho Live
  local/              Launcher, runtime local và kiểm thử
docs/                 Kiến trúc, hợp đồng API, triển khai và báo cáo
data/access/          Banner, ảnh giao diện và sơ đồ dùng trong README
```

## Kiểm thử và tài liệu

<details>
<summary>Lệnh kiểm tra local</summary>

Chạy từ gốc repo sau khi kích hoạt `.venv` và cài dependency.

```bash
python -m unittest discover -s backend/m1-minh-ly/tests
python -m unittest discover -s backend/m2-trung-khang/tests
python -m unittest discover -s backend/m3-trung-duc/tests
python -m unittest discover -s backend/m5-trung-nghia/tests
python -m unittest discover -s deployment/local/tests
npm --prefix frontend/web run build
npm --prefix frontend/web run test:ui
npm --prefix frontend/app run typecheck
npm --prefix frontend/app run lint
npm --prefix frontend/app test
```

Khi thay đổi cấu hình, route hoặc asset của app, có thể kiểm đóng gói bằng `npx expo export --platform ios --platform android` trong `frontend/app`. Với `cfn-lint` đã cài, kiểm template hạ tầng từ gốc repo bằng `cfn-lint -t deployment/template.yaml deployment/live/template.yaml backend/*/infra/*.yaml frontend/infra/*.yaml`. Nghiệm thu phát âm thanh trên AWS và thiết bị thật được thực hiện riêng.

</details>

| Tài liệu | Nội dung |
| --- | --- |
| [Hợp đồng API](docs/CONVENTIONS.md) | Endpoint, dữ liệu, xác thực, giới hạn và cách xử lý lỗi |
| [Báo cáo dự án](docs/REPORT.md) | Phân chia nội dung báo cáo và tiêu chí nghiệm thu |
| [Chi phí AWS](docs/cost-report/aws-cost-report.json) · [Chi phí dịch vụ bổ sung](docs/cost-report/cost-report-additional-services.json) | Dữ liệu theo kỳ dùng để đối chiếu chi phí vận hành |
| [Vấn đáp và demo](docs/VAN-DAP.md) | Câu hỏi ôn tập và các bước kiểm tra trước demo |
| [Quy ước đóng góp](AGENTS.md) | Phạm vi mô-đun, ranh giới tích hợp và bàn giao · [Mẫu pull request](.github/PULL_REQUEST_TEMPLATE.md) |

Giấy phép và ghi công được lưu cùng tài nguyên. [App](frontend/app/LICENSE) · [Thư viện app](frontend/app/licenses/) · [Thư viện web](frontend/web/public/licenses/) · [Font](frontend/web/public/fonts/OFL.txt)
