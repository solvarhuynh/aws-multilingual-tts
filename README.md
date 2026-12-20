<div align="center">
  <img src="frontend/tts-readme-banner.svg" alt="AWS Multilingual TTS — Văn bản đa ngôn ngữ · Tổng hợp giọng nói · Xuất MP3" width="100%" />

  <p>
    <img src="frontend/web/public/brand/hcmute.png" alt="HCMUTE" height="58" />
    &nbsp;&nbsp; | &nbsp;&nbsp;
    <img src="frontend/web/public/brand/aws.webp" alt="Amazon Web Services" height="46" />
  </p>

  <p>
    <img src="https://img.shields.io/badge/Web-React%2019-61DAFB?logo=react&logoColor=20232A" alt="Web: React 19" />
    <img src="https://img.shields.io/badge/Mobile-Expo%2058-111827?logo=expo&logoColor=white" alt="Mobile: Expo SDK 58" />
    <img src="https://img.shields.io/badge/Backend-Python%203.12-3776AB?logo=python&logoColor=white" alt="Backend: Python 3.12" />
    <img src="https://img.shields.io/badge/Infrastructure-AWS%20SAM-FF9900?logo=amazonwebservices&logoColor=white" alt="Infrastructure: AWS SAM" />
  </p>
</div>

# AWS Multilingual TTS

Đồ án Điện toán đám mây của Nhóm 4. TTS Studio chuyển văn bản và tài liệu thành bản thu MP3 trên web và ứng dụng iOS/Android. Người dùng chọn ngôn ngữ, giọng đọc, tốc độ và sắc thái theo khả năng của từng nguồn giọng, sau đó nghe, tải hoặc quản lý bản thu trong lịch sử.

## Chạy local

Cần Python 3.12 và Node.js 22 LTS từ 22.13. Với Expo Go, dùng bản tương thích SDK 58. Cài từ gốc repo:

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -r deployment/local/requirements.txt
npm --prefix frontend/web ci
npm --prefix frontend/app ci
cp -n deployment/local/.env.example deployment/local/.env.local
```

Điền cấu hình vào `deployment/local/.env.local` rồi chạy `npm run dev`. Launcher mở API Python, web tại `http://127.0.0.1:5173` và Metro để quét QR bằng Expo Go. Nhập cùng mã demo ở **Cài đặt** trên web và app. **Ctrl+C** dừng cả ba. S3/SSM local được mô phỏng trong RAM. Tạo giọng hoặc dịch với provider đã cấu hình sẽ dùng quota thật. [Cấu hình env và xử lý lỗi local](deployment/local/README.md)

Để web local và Expo Go dùng chung API đã triển khai trên AWS, chạy trên máy cá nhân:

```bash
npm run dev -- --api-url https://TEN-MIEN.cloudfront.net
```

Thay domain bằng `WebDomain` của stack rồi nhập mã demo của stack trên từng giao diện. Chế độ này chỉ mở web và Metro, dùng lịch sử và catalog từ AWS. Điện thoại cần truy cập được Metro để chạy Expo Go. [Web và app dùng chung backend AWS](deployment/local/README.md#web-và-app-dùng-chung-backend-aws)

Muốn mở riêng một giao diện, dùng `npm --prefix frontend/web run dev` hoặc `npm --prefix frontend/app start`. Khi API base trống, app/web có chế độ nghe thử bằng giọng thiết bị. [Cấu hình riêng web và app](deployment/local/README.md#các-file-env)

## Chức năng và trạng thái

| Chức năng | Phạm vi |
|---|---|
| Tạo giọng đọc | Azure Speech mặc định. Gemini TTS tùy cấu hình. Amazon Polly Standard xuất hiện khi bật các dịch vụ đề bài trên Sydney. |
| Dịch và đọc | Azure Translator tạo bản dịch để người dùng duyệt trước khi gửi đi tổng hợp giọng. |
| Nhập tài liệu và OCR | PDF, DOCX, TXT, Markdown và ảnh. Có OCR trên thiết bị hoặc đọc ảnh trực tuyến qua Gemini khi backend đã bật. |
| Audio Truyện | Quản lý truyện và chương, duyệt bản dịch, tạo audio theo đoạn và nghe bản MP3 ghép của chương. |
| VieNeu | Thu hoặc tải tệp mẫu, nghe lại và lưu hồ sơ giọng. Cần cài model riêng. |
| Bản thu đã lưu | Web và app dùng chung catalog và lịch sử khi kết nối cùng một API và nhập cùng mã demo. |

Chi tiết thao tác và giới hạn tại [hướng dẫn frontend](frontend/README.md), [cấu hình VieNeu](deployment/local/voice/README.md) và [hợp đồng API](docs/CONVENTIONS.md).

## Kiến trúc

| Thành phần | AWS Academy | AWS cá nhân Sydney khi bật `EnableAwsServices` |
|---|---|---|
| Web | CloudFront và S3 private | CloudFront và S3 private |
| API | CloudFront → Lambda Function URL | CloudFront → API Gateway HTTP API cho toàn bộ route, gồm tạo giọng, tài liệu, hồ sơ giọng và Audio Truyện. |
| Tổng hợp MP3 | Lambda worker → Azure Speech | Lambda worker → Azure Speech hoặc Amazon Polly Standard. Gemini TTS bật riêng ở cả hai môi trường. |
| Metadata | S3 JSON | DynamoDB cho job mới và S3 cho job cũ |
| Tệp âm thanh | S3 private, phát qua URL có thời hạn | S3 private, phát qua URL có thời hạn |

Web/app gửi văn bản và giọng đã chọn tới API. API trả `202`, worker Lambda tạo MP3 và cập nhật job. Web/app đọc trạng thái job và lấy URL để phát hoặc tải. Bản Sydney đã tích hợp các dịch vụ bắt buộc của đề. Cần tạo một bản thu Polly mới trên stack thật, đối chiếu metadata DynamoDB và phát MP3 để nghiệm thu. [Kiến trúc AWS Academy](docs/ARCHITECTURE.md) · [Nghiệm thu Sydney](docs/AWS-SYDNEY.md#4-nghiệm-thu-và-chia-việc)

## Triển khai

[Vấn đáp và kiểm tra trước buổi demo](docs/VAN-DAP.md)

- **AWS cá nhân Sydney** (`ap-southeast-2`, stack `tts-sydney`). Xem cách chuẩn bị CloudShell, review changeset, nâng cấp stack hiện có và nghiệm thu Polly/DynamoDB. [Hướng dẫn Sydney](docs/AWS-SYDNEY.md) · [Dự toán chi phí](docs/REPORT.md#chi-phi)
- **AWS Academy** (`us-east-1`, stack `tts-dev`). Xem cách tạo Speech/Translator resource, lưu key, áp dụng changeset và đưa web lên CloudFront. [Hướng dẫn Azure và AWS Academy](docs/AZURE-SPEECH.md)

Key provider nằm ở backend hoặc SSM. Chỉ đặt API base công khai trong `VITE_*` và `EXPO_PUBLIC_*`. Người dùng nhập mã demo ở từng giao diện. Việc triển khai thực hiện riêng trong CloudShell hoặc Lab IDE.

## Cấu trúc repository

```text
backend/             Lambda handlers, Common Layer, template và test theo thành viên
frontend/
  web/               React, Vite, giao diện và trình phát web
  app/               React Native, Expo Router, iOS và Android
  shared/            Mã dùng chung cho catalog, tài liệu, OCR, dịch và Audio Truyện
  infra/             S3 web, CloudFront và OAC
  scripts/           Kiểm tra model nhận diện ngôn ngữ
deployment/
  local/             Launcher, API local và test bằng Moto
  scripts/           Cấu hình, lập changeset và cập nhật web
  template.yaml      Root SAM nối template của các module
  samconfig.toml     Thiết lập lệnh SAM cho AWS Academy
docs/                Kiến trúc, hợp đồng API, triển khai và báo cáo
```

## Phân công và bàn giao

| Thành viên | Phụ trách | Tài liệu |
|---|---|---|
| M1 · Minh Lý | Router, API Gateway, root SAM, quyền và CloudWatch | [M1](backend/m1-minh-ly/README.md) |
| M2 · Trung Khang | Worker, provider tổng hợp và catalog giọng | [M2](backend/m2-trung-khang/README.md) |
| M3 · Trung Đức | Common Layer, DynamoDB/S3, lịch sử và URL phát | [M3](backend/m3-trung-duc/README.md) |
| M4 · Nguyên Khang | Web, app, trình phát, hosting và CloudFront | [M4](frontend/README.md) |
| M5 · Trung Nghĩa | Submit, kiểm tra dữ liệu, điều phối, recovery và thống kê | [M5](backend/m5-trung-nghia/README.md) |

Nhánh `main` tích hợp mã nguồn. Mỗi module giữ README nhiệm vụ và CHANGELOG riêng. Đọc [AGENTS.md](AGENTS.md) trước khi sửa và dùng [mẫu pull request](.github/PULL_REQUEST_TEMPLATE.md) khi bàn giao.

## Kiểm thử

Các lệnh chạy từ gốc repo sau khi cài dependency ở trên. Các suite dùng dữ liệu giả lập.

```bash
for suite in backend/*/tests deployment/local/tests; do
  .venv/bin/python -m unittest discover -s "$suite" || break
done
npm --prefix frontend/web run build
npm --prefix frontend/web run test:ui
npm --prefix frontend/app run typecheck
npm --prefix frontend/app run lint
npm --prefix frontend/app test
```

Khi thay đổi route, asset hoặc cấu hình Expo, chạy `npx expo export --platform ios --platform android` trong `frontend/app`. Khi thay đổi hạ tầng, chạy `cfn-lint deployment/template.yaml backend/*/infra/*.yaml frontend/infra/*.yaml`. Build và test local xác minh mã nguồn. Nghiệm thu phát âm thanh trên thiết bị thật và AWS cần phiên kiểm riêng.

## Tài liệu và giấy phép

- Phụ thuộc, cấu hình định tuyến và mô hình triển khai. [Kiến trúc](docs/ARCHITECTURE.md)
- Endpoint, dữ liệu, auth, giới hạn, lỗi và retry. [Hợp đồng API](docs/CONVENTIONS.md)
- Dữ liệu chi phí, phương pháp dự toán và cách đối chiếu Billing. [Chi phí vận hành](docs/REPORT.md#chi-phi)
- Khung báo cáo, tiêu chí nghiệm thu và chi phí vận hành. [Báo cáo](docs/REPORT.md)
- Ý chính ôn tập, câu hỏi và câu trả lời, bảng kiểm demo. [Vấn đáp](docs/VAN-DAP.md)
- Giấy phép của mã nguồn và tài nguyên. [App](frontend/app/LICENSE) · [Thư viện app](frontend/app/licenses/) · [Thư viện web](frontend/web/public/licenses/) · [Font](frontend/web/public/fonts/OFL.txt)
